import { describe, expect, it } from 'vitest';
import { isCrmUrl, leadPush, matchPush, parseSubscription } from '@/lib/crm/push-payload';
import { freshPairs, groupByOwner, FRESH_MS, type ListingRow, type WishRow } from '@/lib/crm/match';

const NOW = Date.parse('2026-12-22T10:00:00Z');
const wish = (o: Partial<WishRow> = {}): WishRow => ({
  id: 'w1', clientId: 'c1', ownerId: 'b1', createdAt: '2026-12-20T10:00:00Z', transaction: 'predaj', property_type: 'byty', localities: ['Ružomberok'],
  price_min: null, price_max: 150000, area_min: null, rooms_min: null, ...o,
});
const listing = (o: Partial<ListingRow> = {}): ListingRow => ({
  id: 'l1', title: '2-izbový byt', transaction: 'predaj', property_type: 'byty', locality: 'Ružomberok', price: 120000, price_on_request: false,
  area_m2: 55, rooms: 2, updatedAt: '2026-12-22T08:00:00Z', ...o,
});

describe('text upozornenia', () => {
  it('lead neobsahuje osobné údaje, len druh', () => {
    for (const k of ['kontakt', 'dopyt', 'ocenenie', 'kariera', 'iné']) {
      const p = leadPush(k);
      expect(p.url).toBe('/crm/dopyty/');
      expect(JSON.stringify(p)).not.toMatch(/@|\d{6}/);
    }
  });
  it('zhoda má počet a odkaz na inzerát, bez mena klienta', () => {
    expect(matchPush('abc', '  3-izbový   byt ', 1).body).toContain('1 vášmu klientovi');
    expect(matchPush('abc', 'x', 3).body).toContain('3 vašim klientom');
    expect(matchPush('abc', 'x', 3).url).toBe('/crm/inzeraty/abc/');
    expect(matchPush('abc', 'a'.repeat(300), 2).body.length).toBeLessThan(160);
  });
  it('odkaz smie viesť len do CRM', () => {
    expect(isCrmUrl('/crm/dopyty/')).toBe(true);
    for (const u of ['https://evil.test/', '//evil.test', '/crm/../x', '/web/', 5, null]) expect(isCrmUrl(u)).toBe(false);
  });
});

describe('predplatné z prehliadača', () => {
  const ok = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'BNc_-abc123', auth: 'xyz_-123' } };
  it('prijme platné', () => expect(parseSubscription(ok)).toEqual({ endpoint: ok.endpoint, p256dh: 'BNc_-abc123', auth: 'xyz_-123' }));
  it('odmietne http, chýbajúce a podozrivé hodnoty', () => {
    expect(parseSubscription({ ...ok, endpoint: 'http://x.test/a' })).toBeNull();
    expect(parseSubscription({ ...ok, endpoint: `https://x.test/${'a'.repeat(1000)}` })).toBeNull();
    expect(parseSubscription({ ...ok, keys: { p256dh: 'a b', auth: 'x' } })).toBeNull();
    expect(parseSubscription({ endpoint: ok.endpoint })).toBeNull();
    expect(parseSubscription(null)).toBeNull();
  });
});

describe('nová zhoda', () => {
  it('ponuka zmenená po vzniku kritéria sa oznámi', () => {
    expect(freshPairs([wish()], [listing()], new Set(), NOW)).toHaveLength(1);
  });
  it('už oznámená dvojica sa neopakuje', () => {
    expect(freshPairs([wish()], [listing()], new Set(['w1|l1']), NOW)).toHaveLength(0);
  });
  it('ponuka staršia než kritérium alebo než 3 dni sa neoznamuje', () => {
    expect(freshPairs([wish({ createdAt: '2026-12-22T09:00:00Z' })], [listing()], new Set(), NOW)).toHaveLength(0);
    expect(freshPairs([wish({ createdAt: '2026-12-01T00:00:00Z' })], [listing({ updatedAt: new Date(NOW - FRESH_MS - 1000).toISOString() })], new Set(), NOW)).toHaveLength(0);
  });
  it('nezodpovedajúca ponuka sa neoznamuje', () => {
    expect(freshPairs([wish()], [listing({ price: 200000 })], new Set(), NOW)).toHaveLength(0);
    expect(freshPairs([wish()], [listing({ locality: 'Žilina' })], new Set(), NOW)).toHaveLength(0);
  });
  it('viac kritérií jedného klienta je jedna zhoda, dvaja klienti dve', () => {
    const pairs = freshPairs([wish({ id: 'w1' }), wish({ id: 'w2', price_max: 130000 }), wish({ id: 'w3', clientId: 'c2' })], [listing()], new Set(), NOW);
    const g = groupByOwner(pairs);
    expect(g).toHaveLength(1);
    expect(g[0]?.clients).toBe(2);
  });
  it('rôzni makléri dostanú každý svoje', () => {
    expect(groupByOwner(freshPairs([wish(), wish({ id: 'w2', ownerId: 'b2', clientId: 'c9' })], [listing()], new Set(), NOW))).toHaveLength(2);
  });
});
