import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  BUILDING_TYPES, CATEGORY_GROUPS, ELECTRIC, EQUIP, ESTATE, EXTRA_STATES, GAS, GROUND_TYPES, HEATING, HOUSE_TYPES, OWNERSHIP, POSITIONS, SEWAGE, TERRITORY, WATER,
  buildFeed, feedKey, missingForNeh, missingCount, needsFor, parseNehForm, splitAddress, splitName, suggestNeh, type FeedRow, type LocationLookup, type NehAd, type NehBroker, type NehData,
} from '../lib/crm/nehnutelnosti';
import { cityParts, guessStreet, guessTown, searchTowns, streetsOf, townById } from '../lib/crm/nehnutelnosti-locations';
import { photoSignature, same } from '../lib/crm/nehnutelnosti-key';

vi.mock('server-only', () => ({}));
const db = vi.hoisted(() => ({ rows: [] as unknown[], error: null as null | { message: string }, rpc: [] as unknown[] }));
vi.mock('../lib/crm/service', () => ({
  exportClient: () => ({
    from: () => { const q: Record<string, unknown> = {}; for (const k of ['select', 'in', 'order', 'eq']) q[k] = () => q; q.range = async () => ({ data: db.error ? null : db.rows, error: db.error }); q.maybeSingle = async () => ({ data: db.rows[0] ?? null, error: db.error }); return q; },
    rpc: async (name: string, args: unknown) => { db.rpc.push([name, args]); return { error: null }; },
  }),
  downloadPrivateFile: async () => new Uint8Array([1, 2, 3]),
}));

const loc: LocationLookup = { town: townById, parts: cityParts, streets: streetsOf };
const RK = 510998;
const street = streetsOf(RK)[0]!;
const flatData: NehData = { category: 13, position: 30826, ownership: 344, floors: 5, year_built: 1984, building_type: [416], town_id: RK, street_id: street.id };
const ad: NehAd = {
  id: '11111111-1111-4111-8111-111111111111', mandate_id: null, broker_id: 'b', source: 'rozia', source_url: null, status: 'aktivny', title: '3-izbový byt', description: 'Vymyslený byt.',
  transaction: 'predaj', property_type: 'byty', locality: 'Ružomberok', street: 'Tajná 5', price: 120000, price_on_request: false, area_m2: 68.5, land_area_m2: null, rooms: 3, floor: 3,
  condition: 'povodny', energy_class: 'A1', created_at: '2026-12-01T10:00:00+00:00', updated_at: '2026-12-02T10:00:00+00:00', web_status: null, web_price: null, web_price_on_request: null, web_changed_at: null,
  nehnutelnosti: flatData,
};
const house: NehAd = { ...ad, id: '22222222-2222-4222-8222-222222222222', property_type: 'domy', status: 'rezervovany', land_area_m2: 600, energy_class: null,
  nehnutelnosti: { category: 20, ownership: 344, floors: 2, year_built: 1990, building_area: 120.5, building_type: [418], ground_type: 398, water: [693, 694], electric: [701], gas: [705], sewage: [710], no_energy_cert: true, town_id: 510599, street_id: 0, house_type: 975 } };
const land: NehAd = { ...ad, id: '33333333-3333-4333-8333-333333333333', property_type: 'pozemky', area_m2: null, land_area_m2: 900, rooms: null, floor: null, condition: null, energy_class: null, price: null, price_on_request: true,
  nehnutelnosti: { category: 30, ownership: 344, ground_type: 396, water: [692], electric: [699], gas: [24709], sewage: [24711], territory: 825, town_id: RK, street_id: 0 } };
const broker: NehBroker = { id: 'b', full_name: 'Ing. Ján Vzor, PhD.', email: 'jan@example.com', phone: '0900 000 000', branch: { id: 'p', name: 'Ružomberok', city: 'Ružomberok', street: 'Podhora 1330/48', zip: '034 01', phone: '0900000001', email: 'info@example.com' } };
const photos = [{ id: 'f1', is_ai: false, is_visual: false }, { id: 'f2', is_ai: true, is_visual: true }];
const row = (a: NehAd, b: NehBroker | null = broker): FeedRow => ({ ad: a, photos, broker: b });
const url = (p: { id: string }) => `https://example.com/${p.id}.jpg`;

/** Kontrola podľa schémy, ktorú zverejňuje portál (kópia v tests/fixtures, verzia 1.2.0). */
const schemas = JSON.parse(readFileSync(new URL('./fixtures/nehnutelnosti-schema.json', import.meta.url), 'utf8')).components.schemas as Record<string, any>;
// Príznaky fotiek popisuje dokumentácia (stránka Image), v súbore schémy ešte chýbajú.
schemas.Image.properties.flags ??= { type: 'array', items: { type: 'string', enum: ['ai', 'visualization'] } };
function validate(value: any, s: any, path = ''): string[] {
  if (s.$ref) return validate(value, schemas[s.$ref.split('/').pop()], path);
  if (value === null) return s.nullable ? [] : [`${path}: null`];
  if (s.enum && !s.enum.includes(value)) return [`${path}: ${value} nie je v číselníku`];
  if (s.type === 'array') return Array.isArray(value) ? value.flatMap((v, i) => validate(v, s.items, `${path}[${i}]`)) : [`${path}: nie je pole`];
  if (s.type === 'object') return [
    ...(s.required ?? []).filter((k: string) => !(k in value)).map((k: string) => `${path}.${k}: chýba`),
    ...Object.entries(value).flatMap(([k, v]) => (s.properties[k] ? validate(v, s.properties[k], `${path}.${k}`) : [`${path}.${k}: neznáme pole`])),
  ];
  const ok = s.type === 'integer' ? Number.isInteger(value) : s.type === 'number' ? typeof value === 'number' : s.type ? typeof value === s.type : true;
  if (!ok) return [`${path}: zlý typ`];
  if ((s.minimum != null && value < s.minimum) || (s.maximum != null && value > s.maximum)) return [`${path}: mimo rozsahu`];
  return [];
}

describe('Nehnutelnosti.sk: číselníky', () => {
  const adv = () => schemas.Advertisement.properties;
  const extra = () => schemas.Extra.properties;
  const enumOf = (s: any): number[] => s.enum ?? s.items.enum;
  it('každý kód v Rozii je v schéme portálu', () => {
    const pairs: [string, { id: number }[], () => any][] = [
      ['category', CATEGORY_GROUPS.flatMap((g) => g.items), () => adv().category], ['state', EXTRA_STATES, () => adv().real_estate_state], ['position', POSITIONS, () => adv().position],
      ['ownership', OWNERSHIP, () => adv().ownership], ['building', BUILDING_TYPES, () => adv().building_type], ['ground', GROUND_TYPES, () => adv().ground_type], ['equip', EQUIP, () => adv().equip_type],
      ['estate', ESTATE, () => adv().estate_equipment], ['heating', HEATING, () => adv().heating_system], ['house', HOUSE_TYPES, () => adv().type_of_house], ['territory', TERRITORY, () => adv().territory],
      ['water', WATER, () => extra().water], ['electric', ELECTRIC, () => extra().electric], ['gas', GAS, () => extra().gas], ['sewage', SEWAGE, () => extra().sewage],
    ];
    for (const [name, list, s] of pairs) for (const x of list) expect(enumOf(s()), `${name} ${x.id}`).toContain(x.id);
  });
  it('ponúka všetky druhy okrem zrušeného 78', () => {
    const ours = CATEGORY_GROUPS.flatMap((g) => g.items.map((x) => x.id)).sort((a, b) => a - b);
    expect(ours).toEqual(enumOf(adv().category).filter((x) => x !== 78).sort((a, b) => a - b));
  });
  it('lokality: obec bez diakritiky, jednoznačnosť, ulica', () => {
    expect(searchTowns('ruzomb')[0]).toMatchObject({ id: RK, name: 'Ružomberok', districtId: 508, countyId: 5 });
    expect(guessTown('Ružomberok')?.id).toBe(RK);
    expect(guessTown('Porúbka')).toBeNull();
    expect(guessStreet(RK, 'Podhora 1330/48')?.name).toBe('Podhora');
    expect(guessStreet(RK, 'Vymyslená 1')).toBeNull();
    expect(cityParts(RK).map((p) => p.name)).toContain('Černová');
    expect(searchTowns('r')).toEqual([]);
  });
});

describe('Nehnutelnosti.sk: povinné polia', () => {
  it('tabuľka podmienených polí portálu', () => {
    expect(needsFor(13)).toEqual(['usable', 'state', 'year', 'energy', 'position', 'floor', 'floors', 'building_type']);
    expect(needsFor(27)).toEqual(needsFor(20));
    expect(needsFor(30747)).toEqual(['land', 'ground', 'media']);
    expect(needsFor(46)).not.toContain('floors');
    expect(needsFor(8)).toContain('media');
    expect(needsFor(60)).not.toContain('ground');
  });
  it('úplný inzerát prejde, prázdny vymenuje všetko', () => {
    for (const a of [ad, house, land]) expect(missingCount(missingForNeh(a, 1, broker, loc)), a.id).toBe(0);
    const m = missingForNeh({ ...ad, nehnutelnosti: {}, description: null, price: null }, 0, null, loc);
    expect(m).toEqual({ ad: ['popis', 'cena', 'aspoň jedna fotka'], form: ['druh nehnuteľnosti', 'obec', 'vlastníctvo'], broker: ['maklér inzerátu'] });
  });
  it('druh musí sedieť s typom inzerátu, ulica sa vyžaduje len kde ju portál pozná', () => {
    expect(missingForNeh({ ...ad, nehnutelnosti: { ...flatData, category: 20 } }, 1, broker, loc).form[0]).toContain('nesedí');
    const { street_id: _s, ...noStreet } = flatData;
    expect(missingForNeh({ ...ad, nehnutelnosti: noStreet }, 1, broker, loc).form).toEqual(['ulica']);
    expect(missingForNeh({ ...ad, nehnutelnosti: { ...flatData, street_id: 0, show_street: true } }, 1, broker, loc).form).toHaveLength(1);
  });
  it('kontakt makléra a pobočky', () => {
    expect(missingForNeh(ad, 1, { ...broker, phone: null, branch: { ...broker.branch!, street: 'Hlavná', phone: null } }, loc).broker).toEqual(['telefón makléra', 'pobočka Ružomberok: ulica a číslo, telefón']);
  });
  it('predvyplnenie', () => {
    expect(suggestNeh(ad)).toEqual({ ownership: 344, category: 13, position: 30826 });
    expect(suggestNeh({ ...ad, rooms: 7, floor: 0 })).toMatchObject({ category: 15, position: 368 });
    expect(suggestNeh(land)).toEqual({ ownership: 344 });
  });
  it('mená a adresy', () => {
    expect(splitName('Ing. Ján Vzor, PhD.')).toEqual({ before: 'Ing.', first: 'Ján', last: 'Vzor', after: 'PhD.' });
    expect(splitName('Vzor')).toEqual({ before: null, first: null, last: 'Vzor', after: null });
    expect(splitAddress('Podhora 1330/48')).toEqual({ street: 'Podhora', number: '1330/48' });
    expect(splitAddress('Námestie 1. mája 5 A')).toEqual({ street: 'Námestie 1. mája', number: '5A' });
    expect(splitAddress('Podhora')).toBeNull();
  });
});

describe('Nehnutelnosti.sk: formulár', () => {
  const parse = (v: Record<string, string | string[]>) => parseNehForm((k) => String(v[k] ?? ''), (k) => ([] as string[]).concat(v[k] ?? []), loc);
  it('prečíta hodnoty a prázdne vynechá', () => {
    expect(parse({ category: '20', building_area: '120,5', year_built: '1990', water: ['693', '694'], gas: '', town_id: String(RK), street_id: '0', no_energy_cert: '1' }))
      .toEqual({ data: { category: 20, building_area: 120.5, year_built: 1990, water: [693, 694], town_id: RK, street_id: 0, no_energy_cert: true } });
  });
  it('odmietne cudzie kódy, rozpor a cudziu ulicu', () => {
    expect(parse({ category: '78' })).toHaveProperty('error');
    expect(parse({ water: ['693', '24704'] })).toHaveProperty('error');
    expect(parse({ year_built: '1850' })).toEqual({ error: 'Skontrolujte: rok výstavby (1900 až 2030).' });
    expect(parse({ town_id: '510599', street_id: String(street.id) })).toHaveProperty('error');
    expect(parse({ town_id: '1' })).toHaveProperty('error');
  });
});

describe('Nehnutelnosti.sk: súbor', () => {
  const { feed, sent, skipped } = buildFeed([row(ad), row(house), row(land), row({ ...ad, id: 'x', nehnutelnosti: {} })], loc, url);
  const ads = (feed[0] as any).user_data[0].advertisements;
  it('zodpovedá schéme portálu, neúplný inzerát sa vynechá', () => {
    expect(validate(feed, schemas.Import)).toEqual([]);
    expect(sent).toHaveLength(3);
    expect(skipped.map((s) => s.id)).toEqual(['x']);
    expect(feed).toHaveLength(1);
  });
  it('kódy, plochy, stav a fotky', () => {
    expect(ads[0]).toMatchObject({ transaction: 127, units: 147, price: 120000, usable_area: 68.5, building_area: 0, land_area: 0, availability: 30822, real_estate_state: 139, building_energy_rating_certificate: 305, floor: 3,
      location: { state_id: 1, county_id: 5, district_id: 508, region_id: RK, street_id: street.id }, street: street.name, show_street: false });
    expect(ads[0].images).toEqual([{ url: 'https://example.com/f1.jpg' }, { url: 'https://example.com/f2.jpg', flags: ['ai', 'visualization'] }]);
    expect(ads[1]).toMatchObject({ availability: 242, building_energy_rating_certificate: 20030, extra: { water: [693, 694], gas: [705] }, type_of_house: 975 });
    expect(ads[2]).not.toHaveProperty('building_type');
    expect(ads[2]).toMatchObject({ usable_area: 0, land_area: 900 });
  });
  it('interná adresa a suma pri cene dohodou sa neodošlú', () => {
    expect(JSON.stringify(feed)).not.toContain('Tajná');
    const r = buildFeed([row({ ...ad, price: 99999, price_on_request: true })], loc, url);
    expect(JSON.stringify(r.feed)).not.toContain('99999');
    expect((r.feed[0] as any).user_data[0].advertisements[0]).toMatchObject({ price: 0, price_by_agreement: true });
  });
  it('prenájom má cenu za mesiac', () => {
    expect((buildFeed([row({ ...ad, transaction: 'prenajom' })], loc, url).feed[0] as any).user_data[0].advertisements[0]).toMatchObject({ transaction: 123, units: 149 });
  });
});

describe('Nehnutelnosti.sk: vypínač a adresy', () => {
  const KEY = 'k'.repeat(40);
  const raw = { ...ad, photos: [{ ...photos[0]!, position: 0, created_at: '' }], broker: { ...broker, profile: { phone: broker.phone } }, portals: [{ portal: 'nehnutelnosti', state: 'caka', exported_at: null, confirmed_at: '' }] };
  const feedRoute = async (key: string) => (await import('../app/api/export/nehnutelnosti/[key]/route')).GET(new Request('https://x/'), { params: Promise.resolve({ key }) });
  const photoRoute = async (id: string, file: string) => (await import('../app/api/export/foto/[id]/[file]/route')).GET(new Request('https://x/'), { params: Promise.resolve({ id, file }) });
  afterEach(() => { vi.unstubAllEnvs(); db.rows = []; db.error = null; db.rpc = []; });

  it('bez kľúča alebo s krátkym kľúčom export neexistuje', async () => {
    expect(feedKey({})).toBeNull();
    expect(feedKey({ NEHNUTELNOSTI_FEED_KEY: 'kratky' })).toBeNull();
    db.rows = [raw];
    vi.stubEnv('NEHNUTELNOSTI_FEED_KEY', '');
    expect((await feedRoute('')).status).toBe(404);
    expect((await feedRoute(KEY)).status).toBe(404);
    expect(db.rpc).toEqual([]);
  });
  it('s kľúčom vráti potvrdené inzeráty a zapíše odovzdanie; ručne vložený vynechá', async () => {
    vi.stubEnv('NEHNUTELNOSTI_FEED_KEY', KEY);
    db.rows = [raw, { ...raw, id: 'rucny', portals: [{ ...raw.portals[0], state: 'zverejneny' }] }, { ...raw, id: 'nepotvrdeny', portals: [] }];
    expect((await feedRoute('zly')).status).toBe(404);
    const res = await feedRoute(KEY);
    const body = await res.json() as any;
    expect(res.status).toBe(200);
    expect(body[0].user_data[0].advertisements).toHaveLength(1);
    expect(db.rpc).toEqual([['mark_portal_exported', { p_portal: 'nehnutelnosti', p_ids: [ad.id] }]]);
  });
  it('chyba databázy je 503, nie prázdna ponuka', async () => {
    vi.stubEnv('NEHNUTELNOSTI_FEED_KEY', KEY);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    db.error = { message: 'x' };
    expect((await feedRoute(KEY)).status).toBe(503);
  });
  it('fotka len s podpisom a len kým je inzerát v súbore', async () => {
    const id = '44444444-4444-4444-8444-444444444444';
    vi.stubEnv('NEHNUTELNOSTI_FEED_KEY', KEY);
    db.rows = [{ storage_path: 'a/b.jpg', listing: { status: 'aktivny', portals: raw.portals } }];
    expect((await photoRoute(id, `${photoSignature(KEY, id)}.jpg`)).status).toBe(200);
    expect((await photoRoute(id, 'ukazka.jpg')).status).toBe(404);
    db.rows = [{ storage_path: 'a/b.jpg', listing: { status: 'predany', portals: raw.portals } }];
    expect((await photoRoute(id, `${photoSignature(KEY, id)}.jpg`)).status).toBe(404);
    expect(same('a', 'ab')).toBe(false);
  });
});
