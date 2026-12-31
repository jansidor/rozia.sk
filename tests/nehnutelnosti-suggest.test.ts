import { describe, expect, it } from 'vitest';
import type { Ad } from '../lib/crm/ads';
import type { StoredLv } from '../lib/crm/lv';
import type { NehData } from '../lib/crm/nehnutelnosti';
import { cityParts, guessStreet, partNamed, streetsOf, townById, townsNamed } from '../lib/crm/nehnutelnosti-locations';
import { mergeSuggestion, suggestFrom, type Places, type Sources } from '../lib/crm/nehnutelnosti-suggest';

const places: Places = { town: townById, parts: cityParts, streets: streetsOf, townsNamed, partNamed, streetNamed: guessStreet };
const base: Ad = {
  id: 'x', mandate_id: null, broker_id: 'b', source: 'rozia', source_url: null, status: 'aktivny', title: 'Vymyslený inzerát', description: null, transaction: 'predaj', property_type: 'byty', locality: null, street: null,
  price: 100000, price_on_request: false, area_m2: null, land_area_m2: null, rooms: null, floor: null, condition: null, energy_class: null, created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-01T10:00:00Z',
  web_status: null, web_price: null, web_price_on_request: null, web_changed_at: null,
};
const sug = (ad: Partial<Ad>, rest: Partial<Sources> = {}) => suggestFrom({ ad: { ...base, ...ad }, ...rest }, places);
const text = (property_type: string, description: string, ad: Partial<Ad> = {}) => sug({ property_type, description, ...ad });
const merged = (src: Sources, saved: NehData = {}) => mergeSuggestion(src.ad, saved, suggestFrom(src, places), (t) => streetsOf(t).length > 0);
/** Povinné polia, ktoré ostanú prázdne. */
const manual = (src: Sources) => { const m = merged(src); return m.required.filter((k) => (m.data as Record<string, unknown>)[k] === undefined && (m.ad as Record<string, unknown>)[k] === undefined); };

const lv = (o: Partial<StoredLv>): StoredLv => ({ lvNo: '1', district: 'Ružomberok', municipality: 'Ružomberok', cadastralArea: 'Ružomberok', parcels: [], buildings: [], units: [], ...o });

/** Vymyslené nehnuteľnosti: s náborom (pracovný list, LV) a len s textom, ako ponuka načítaná z webu. */
const SAMPLES: Record<string, Sources> = {
  'byt s náborom': { ad: { ...base, mandate_id: 'm', title: '3-izbový byt, Podhora', street: 'Podhora 5', area_m2: 68, description: 'Byt sa nachádza na 3. poschodí panelového domu. Dom má 6 nadzemných podlaží. Energetická trieda C.' },
    worksheet: { mesto: 'Ružomberok', ulica: 'Podhora', cislo: '5', izby: '3', poschodie: '3', poschodi: '5', vytah: 'áno', vek: '1978', material: 'panel', stav: 'pôvodný', exterier__balkon: '4', kurenie: ['ústredné'], vlastnictvo: 'BSM' },
    lv: lv({ units: [{ entrance: '1', floor: '3', number: '7', commonShare: null }] }), owners: ['Vzorová Jana'] },
  'byt len s textom': { ad: { ...base, title: '2-izbový byt, Ružomberok', area_m2: 55, rooms: 2, condition: 'rekonstrukcia', description: 'Byt v osobnom vlastníctve na 2. poschodí v tehlovom bytovom dome.\nBytový dom bol postavený v roku 1962.\nLoggia, pivnica.' } },
  'dom s náborom': { ad: { ...base, mandate_id: 'm', property_type: 'domy', title: 'Rodinný dom, Likavka', description: 'Pozemok je rovinatý. Dom je napojený na elektrinu, vodovod a plyn.', area_m2: 140 },
    worksheet: { mesto: 'Likavka', ulica: 'Hlavná', izby: '5', podlazia: '2', vek: '1995', plocha_zastavana: '110', plocha_pozemku: '640', material: 'tehla', stav: 'čiastočne zrekonštruovaný', kanalizacia: 'verejná kanalizácia', garaz: 'vstavaná', vlastnictvo: 'výlučné' },
    lv: lv({ municipality: 'Likavka' }), owners: ['Vzor Peter'] },
  'dom len s textom': { ad: { ...base, property_type: 'domy', title: 'Rodinný dom, Likavka', land_area_m2: 640, condition: 'povodny', description: 'Dvojpodlažný rodinný dom bol postavený v roku 1968 z tehly.\nPozemok je mierne svahovitý.\nIS: vodovod, elektrina, kanalizácia\nMožnosť napojenia na plyn.' } },
  'pozemok s náborom': { ad: { ...base, mandate_id: 'm', property_type: 'pozemky', title: 'Stavebný pozemok, Ludrová', description: 'Slnečný pozemok.' },
    worksheet: { mesto: 'Ludrová', vymera: '900', sklon: 'mierny svah', siete: ['prípojka vody', 'el. energia', 'kanalizácia'], ucel: ['rodinný dom'] }, lv: lv({ municipality: 'Ludrová' }), owners: ['Vzor Peter'] },
  'pozemok len s textom': { ad: { ...base, property_type: 'pozemky', title: 'Stavebný pozemok, Ludrová', description: 'Pozemok na výstavbu rodinného domu.\nVýmera: 900 m²\nTerén: rovinatý\nIS: voda, elektrina, kanalizácia na hranici pozemku' } },
};

describe('Návrh údajov: koľko povinných polí ostane ručne', () => {
  it.each([['byt s náborom', []], ['byt len s textom', ['street_id', 'energy_class', 'floors']], ['dom s náborom', ['street_id', 'energy_class']],
    ['dom len s textom', ['street_id', 'ownership', 'area_m2', 'building_area', 'energy_class', 'gas']], ['pozemok s náborom', ['gas']], ['pozemok len s textom', ['ownership', 'gas']]] as [string, string[]][])('%s', (name, left) => {
    expect(manual(SAMPLES[name]!).sort()).toEqual([...left].sort());
  });
  it('každá navrhnutá hodnota má zdroj', () => {
    for (const s of Object.values(SAMPLES)) { const m = merged(s); for (const k of m.proposed) expect(m.from[k], k).toBeTruthy(); }
  });
});

describe('Návrh údajov: neisté ostane prázdne', () => {
  it('dva zdroje si odporujú: prázdne a povie prečo', () => {
    const s = sug({ description: 'Byt v tehlovom bytovom dome.' }, { worksheet: { material: 'panel' } });
    expect(s.data.building_type).toBeUndefined();
    expect(s.notes.building_type).toMatch(/Panel \(pracovný list\).*Tehla \(text inzerátu/);
  });
  it('vety s výhradou a o inej stavbe sa neberú', () => {
    const b = text('byty', 'Byt je bez balkóna. Možnosť dokúpiť garáž. Krb je možné osadiť. Panelová garáž je pri dome. Garáž bola postavená v roku 1990. V blízkosti je terasa kaviarne.');
    expect(b.data.estate).toBeUndefined(); expect(b.data.heating).toBeUndefined(); expect(b.data.building_type).toBeUndefined(); expect(b.data.year_built).toBeUndefined();
    const d = text('domy', 'Deliace priečky sú z pórobetónových tvárnic. Rovinatý terén, vzadu mierne svahovitý. Plyn: 40 €. Možnosť zavedenia plynovej prípojky.', { title: 'Rodinný dom' });
    expect(d.data.building_type).toBeUndefined(); expect(d.data.ground_type).toBeUndefined(); expect(d.notes.ground_type).toBeTruthy(); expect(d.data.gas).toBeUndefined();
  });
  it('terén len časti pozemku, miesto pre garáž, úžitková voda a prízemie zariadení sa neberú', () => {
    const d = text('domy', 'Pozemok je rovinatý.\nZadná časť pozemku je svahovitá.\nMiesto na výstavbu garáže.\nVoda: úžitková, privedená.', { title: 'Rodinný dom' });
    expect(d.data.ground_type).toBeUndefined(); expect(d.notes.ground_type).toContain('časť pozemku'); expect(d.data.estate).toBeUndefined(); expect(d.data.water).toBeUndefined();
    expect(text('domy', 'Dom má zavedenú elektrinu a voda je z vlastnej studne, pripojená.').data.water).toEqual([694]);
    expect(text('komercnepriestory', 'Sociálne zariadenia a priestory sú na prízemí.').ad.floor).toBeUndefined();
  });
  it('rekonštrukcia kúpeľne alebo bytového domu nie je stav bytu', () => {
    expect(text('byty', 'Kúpeľňa po kompletnej rekonštrukcii v roku 2020. Bytový dom prešiel kompletnou rekonštrukciou.').ad.condition).toBeUndefined();
    expect(text('byty', 'Byt prešiel kompletnou rekonštrukciou.').ad.condition).toBe('rekonstrukcia');
  });
  it('počet poschodí z pracovného listu sa len ukáže', () => {
    const s = sug({}, { worksheet: { poschodie: '3', poschodi: '5' } });
    expect(s.data.floors).toBeUndefined(); expect(s.notes.floors).toContain('5'); expect(s.ad.floor).toBe(3);
  });
  it('dve rôzne poschodia, výmery či roky sa nevyberajú', () => {
    const s = text('byty', 'Byt je na 1. poschodí. Druhý byt je na 4. poschodí.');
    expect(s.ad.floor).toBeUndefined(); expect(s.data.position).toBeUndefined();
    expect(text('pozemky', 'Výmera: 570 m²\nVýmera: 640 m²').ad.land_area_m2).toBeUndefined();
  });
  it('vlastníctvo sa bez zdroja nepredpokladá', () => { expect(sug({}).data.ownership).toBeUndefined(); expect(sug({}, { owners: ['Vzor, s.r.o.'] }).data.ownership).toBe(341); });
  it('zariadená kuchyňa nie je zariadený byt', () => {
    expect(text('byty', 'Kompletne zariadená kuchyňa.').data.equip_type).toBeUndefined();
    expect(text('byty', 'Byt sa predáva nezariadený.').data.equip_type).toBe(530);
  });
});

describe('Návrh údajov: čítanie textu', () => {
  it('rok, podlažia, materiál, plochy, siete', () => {
    const s = text('domy', 'Dvoj-podlažný dom bol postavený v r. 1941.\nNosné konštrukcie sú zo škvarobetónových tvárnic.\nZastavaná plocha: 1 153,5 m²\nPlocha pozemku: 1.252 m2\nDom je napojený na elektrickú, vodovodnú aj kanalizačnú sieť, má vlastnú studňu a žumpu.', { title: 'Rodinný dom' });
    expect(s.data).toMatchObject({ category: 20, year_built: 1941, floors: 2, building_type: [414], building_area: 1153.5, electric: [698], water: [693, 694], sewage: [710, 712] });
    expect(s.ad.land_area_m2).toBe(1252); expect(s.from.year_built).toContain('postavený v r. 1941');
  });
  it('siete na hranici pozemku sú „v blízkosti“, všetky siete na pozemku sú všetky', () => {
    expect(text('pozemky', 'IS: voda, elektrina, kanalizácia na hranici pozemku').data).toMatchObject({ water: [692], electric: [699], sewage: [713] });
    expect(text('pozemky', 'Všetky inžinierske siete na pozemku').data).toMatchObject({ water: [691], electric: [698], gas: [705], sewage: [710] });
    expect(text('pozemky', 'Elektrina a voda sú pri alebo na pozemku').data.water).toBeUndefined();
    expect(text('pozemky', 'IS: voda, elektrina').data.water).toBeUndefined();
  });
  it('prízemie, posledné poschodie, garsónka, holodom, bungalov, chata', () => {
    expect(text('byty', 'Byt sa nachádza na prízemí.')).toMatchObject({ ad: { floor: 0 }, data: { position: 368 } });
    expect(text('byty', 'Pivnica k bytu je na prízemí.').ad.floor).toBeUndefined();
    expect(text('byty', 'Byt je na 8. poschodí, na poslednom poschodí.').data.position).toBe(26103);
    expect(text('byty', '', { title: 'Garsónka', rooms: 1 }).data.category).toBe(9);
    expect(text('domy', 'Bungalov v štádiu holodomu.', { title: 'Novostavba' }).data).toMatchObject({ category: 20, state: 140, house_type: 977 });
    expect(text('domy', '', { title: 'Chata pri lese' }).data.category).toBe(26);
    expect(text('byty', 'Energetická trieda: B').ad.energy_class).toBe('B');
    expect(text('byty', 'Energetický certifikát nie je vypracovaný.').data.no_energy_cert).toBe(true);
  });
});

describe('Návrh údajov: lokalita', () => {
  it('obec z LV, inzerátu, časti obce, názvu a textu', () => {
    expect(sug({}, { lv: lv({}) }).from.town_id).toBe('list vlastníctva');
    expect(sug({ locality: 'Ružomberok', street: 'Podhora 5' }).data).toMatchObject({ town_id: 510998, street_id: 11980 });
    expect(sug({ title: 'Dom na predaj, LIKAVKA' }).data.town_id).toBe(510599);
    expect(sug({ description: 'Dom v obci Likavka pri meste.' }).data.town_id).toBe(510599);
  });
  it('rôzne obce alebo rovnomenná obec bez okresu ostanú prázdne', () => {
    const s = sug({ locality: 'Likavka' }, { lv: lv({}) });
    expect(s.data.town_id).toBeUndefined(); expect(s.notes.town_id).toContain('Likavka');
    expect(sug({ title: 'Rodinný dom, RYBÁRPOLE' }).data.town_id).toBe(510998);
    const twin = ['Porúbka', 'Lúčky', 'Kalinov'].find((n) => townsNamed(n).length > 1)!;
    expect(sug({ locality: twin }).data.town_id).toBeUndefined();
    const t = townsNamed(twin)[0]!;
    expect(sug({ locality: twin }, { lv: lv({ municipality: twin, district: t.district }) }).data.town_id).toBe(t.id);
  });
});

describe('Návrh a uložené údaje', () => {
  const src = SAMPLES['byt s náborom']!;
  it('uložené má prednosť, zámerne prázdne nepovinné sa nevracia, chýbajúce povinné áno', () => {
    const m = merged(src, { category: 12, ownership: 344 });
    expect(m.data.category).toBe(12); expect(m.from.category).toBeUndefined(); expect(m.data.estate).toBeUndefined();
    expect(m.data.year_built).toBe(1978); expect(m.proposed).toContain('year_built'); expect(m.from.ownership).toBeTruthy();
  });
  it('k inej uloženej obci sa ulica nenavrhuje', () => { expect(merged(src, { town_id: 510599 }).data.street_id).toBeUndefined(); });
  it('údaje, ktoré inzerát má, sa nenavrhujú', () => { expect(merged({ ...src, ad: { ...src.ad, floor: 1 } }).ad.floor).toBeUndefined(); });
});
