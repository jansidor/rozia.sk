import { describe, expect, it } from 'vitest';
import { buildChange, sanitizeChange, searchFilters } from '../lib/crm/assistant-listings';
import { ASSISTANT_SYSTEM } from '../lib/crm/assistant';
import type { Ad } from '../lib/crm/ads';

const ad = {
  id: '11111111-1111-4111-8111-111111111111', mandate_id: null, broker_id: null, source: 'rozia', source_url: null, status: 'aktivny', title: '3-izbový byt Trnava',
  description: null, transaction: 'predaj', property_type: 'byty', locality: 'Trnava', street: null, price: 150000, price_on_request: false, area_m2: 70, land_area_m2: null,
  rooms: 3, floor: 2, condition: null, energy_class: null, created_at: '', updated_at: '', web_status: null, web_price: null, web_price_on_request: null, web_changed_at: null,
} as Ad;

describe('AI pomocník: zmeny inzerátov', () => {
  it('zmení cenu a ukáže rozdiel', () => {
    const b = buildChange(ad, { price: '145 000' });
    expect('error' in b).toBe(false);
    if ('error' in b) return;
    expect(b.data?.price).toBe(145000);
    expect(b.status).toBeNull();
    expect(b.lines[0]?.label).toBe('Cena');
  });
  it('zmení stav bez zápisu údajov', () => {
    const b = buildChange(ad, { status: 'predany' });
    if ('error' in b) throw new Error(b.error);
    expect(b.status).toBe('predany');
    expect(b.data).toBeNull();
  });
  it('odmietne neplatný stav, cenu a nezmenu', () => {
    expect('error' in buildChange(ad, { status: 'hotovo' })).toBe(true);
    expect('error' in buildChange(ad, { price: 'abc' })).toBe(true);
    expect('error' in buildChange(ad, { status: 'aktivny' })).toBe(true);
  });
  it('nová cena zruší cenu dohodou', () => {
    const b = buildChange({ ...ad, price: null, price_on_request: true }, { price: '99000' });
    if ('error' in b) throw new Error(b.error);
    expect(b.data?.price_on_request).toBe(false);
  });
  it('sanitizeChange nechá len známe polia', () => {
    expect(sanitizeChange({ price: 5, broker_id: 'x', listing_id: 'y' })).toEqual({ price: '5' });
    expect(sanitizeChange({ broker_id: 'x' })).toBeNull();
    expect(sanitizeChange(null)).toBeNull();
  });
  it('hľadanie: každé slovo je jedna podmienka a špeciálne znaky sa vyčistia', () => {
    expect(searchFilters('Trnava, (byt)')).toHaveLength(2);
    expect(searchFilters('')).toEqual([]);
  });
  it('nástroje na inzeráty sú v prompte len pre makléra a admina', () => {
    expect(ASSISTANT_SYSTEM('broker')).toContain('propose_listing_change');
    expect(ASSISTANT_SYSTEM('admin')).toContain('propose_listing_change');
    expect(ASSISTANT_SYSTEM('lawyer')).not.toContain('propose_listing_change');
    expect(ASSISTANT_SYSTEM('finance')).not.toContain('propose_listing_change');
  });
});

import { listingScope } from '@/lib/crm/assistant-listings';
describe('listingScope', () => {
  const ad = { mandate_id: 'm1', price: 100000 };
  const data = (price: number | null, on = false) => ({ price, price_on_request: on }) as never;
  const active = { asking_price: 100000, status: 'aktivny', anonymized_at: null };
  it('prepojený aktívny nábor: riadok s cenou náboru a hláška o oboch miestach', () => {
    const r = listingScope(ad as never, 'aktivny', data(120000), active);
    expect(r.lines).toHaveLength(1);
    expect(r.lines[0]).toMatchObject({ label: 'Cena v nábore', to: expect.stringMatching(/^120\s000\s€$/) });
    expect(r.hint).toContain('v inzeráte aj v nábore');
    expect(r.hint).toContain('nie na webe realitynb.sk');
  });
  it('uzavretý nábor sa neprepisuje', () => {
    const r = listingScope(ad as never, 'aktivny', data(120000), { ...active, status: 'archiv' });
    expect(r.lines).toHaveLength(0);
    expect(r.hint).toContain('zmení sa len inzerát');
  });
  it('neprepojený inzerát to povie', () => {
    const r = listingScope({ mandate_id: null, price: 100000 } as never, 'aktivny', data(120000), null);
    expect(r.hint).toContain('nie je prepojený s náborom');
  });
  it('cena dohodou nemení cenu náboru', () => {
    const r = listingScope(ad as never, 'aktivny', data(null, true), active);
    expect(r.lines).toHaveLength(0);
    expect(r.hint).toContain('cena náboru ostáva');
  });
  it('bez zmeny ceny sa o nábore nepíše a rozpracovaný uvádza, kto ho vidí', () => {
    const r = listingScope(ad as never, 'rozpracovany', data(100000), active);
    expect(r.lines).toHaveLength(0);
    expect(r.hint).toContain('vidí ho len jeho maklér a admin');
  });
});
