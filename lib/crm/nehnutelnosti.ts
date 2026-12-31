import type { Ad } from './ads';

/**
 * Portál Nehnutelnosti.sk (United Classifieds): údaje, číselníky a povinné polia podľa ich importu.
 * Zdroj: https://plt.unitedclassifieds.sk/import/docs/v1/realsoft/docs/import/intro (schéma 1.2.0, prečítané 31. 12. 2026).
 * Portál si údaje sťahuje ako jeden súbor s celou ponukou a maklérmi (raz za 12 hodín), Rozia mu ich teda neposiela, ale vystavuje:
 * app/api/export/nehnutelnosti/[key]. Kým nie je nastavené NEHNUTELNOSTI_FEED_KEY, adresa neexistuje a nič sa neodovzdáva.
 * Validátor portálu nekontroluje podmienené povinné polia, preto ich kontroluje Rozia (missingForNeh).
 */
export function feedKey(env: Record<string, string | undefined> = process.env): string | null {
  const key = env.NEHNUTELNOSTI_FEED_KEY?.trim() ?? '';
  return /^[A-Za-z0-9_-]{32,128}$/.test(key) ? key : null;
}

export interface Code { id: number; label: string }
const c = (id: number, label: string): Code => ({ id, label });

export const CATEGORY_GROUPS: { label: string; types: readonly string[]; items: Code[] }[] = [
  { label: 'Byty', types: ['byty'], items: [c(9, 'Garsónka'), c(10, 'Dvojgarsónka'), c(11, '1-izbový byt'), c(12, '2-izbový byt'), c(13, '3-izbový byt'), c(14, '4-izbový byt'), c(15, '5 a viac izbový byt'), c(16, 'Apartmán'), c(17, 'Loft'), c(18, 'Mezonet')] },
  { label: 'Domy', types: ['domy'], items: [c(20, 'Rodinný dom'), c(21, 'Vidiecky dom'), c(22, 'Bývalá poľnohospodárska usadlosť'), c(23, 'Mobilný dom'), c(24, 'Hausbót')] },
  { label: 'Chaty a chalupy', types: ['domy', 'stavby'], items: [c(26, 'Chata, drevenica, zrub'), c(27, 'Chalupa, rekreačný domček'), c(28, 'Záhradná chata')] },
  { label: 'Pozemky', types: ['pozemky'], items: [c(30, 'Pozemok pre rodinný dom'), c(31, 'Rekreačný pozemok'), c(32, 'Pozemok pre bytovú výstavbu'), c(33, 'Pozemok pre občiansku vybavenosť'), c(34, 'Komerčná zóna'), c(35, 'Priemyselná zóna'), c(36, 'Zmiešaná zóna'), c(30746, 'Iný stavebný pozemok'), c(37, 'Záhrada'), c(38, 'Sad'), c(39, 'Vinica, chmeľnica'), c(40, 'Lúka, pasienok'), c(41, 'Orná pôda'), c(42, 'Lesný pozemok'), c(43, 'Rybník, vodná plocha'), c(30747, 'Iný poľnohospodársky pozemok'), c(44, 'Pozemok pre reklamu')] },
  { label: 'Priestory', types: ['komercnepriestory'], items: [c(46, 'Kancelárie'), c(47, 'Obchodné priestory'), c(48, 'Reštauračné priestory'), c(49, 'Skladové priestory'), c(50, 'Výrobné priestory'), c(51, 'Opravárenské priestory'), c(52, 'Športové priestory'), c(53, 'Plocha pre reklamu')] },
  { label: 'Objekty', types: ['komercnepriestory', 'stavby'], items: [c(55, 'Bytový dom'), c(56, 'Nájomný dom'), c(57, 'Administratívna budova'), c(58, 'Objekt pre obchod'), c(59, 'Reštaurácia'), c(60, 'Polyfunkčný objekt'), c(61, 'Sklad'), c(62, 'Výrobný objekt'), c(63, 'Opravárenský objekt'), c(64, 'Objekt na chov zvierat'), c(65, 'Hotel, penzión'), c(66, 'Kúpeľný objekt'), c(67, 'Historický objekt'), c(68, 'Prevádzkový areál'), c(69, 'Športový objekt'), c(70, 'Malá elektráreň'), c(71, 'Čerpacia stanica'), c(72, 'Mobilné bunky a stánky')] },
  { label: 'Garáže a parkovanie', types: ['stavby', 'komercnepriestory'], items: [c(8, 'Garáž, parkovacie miesto')] },
];
export const categoriesFor = (propertyType: string | null) => CATEGORY_GROUPS.filter((g) => propertyType != null && g.types.includes(propertyType));
export const categoryLabel = (id: number | null | undefined): string | null => CATEGORY_GROUPS.flatMap((g) => g.items).find((x) => x.id === id)?.label ?? null;

/** Stav, ktorý inzerát v Rozii nemá; inak sa berie zo Stavu v údajoch inzerátu. */
export const EXTRA_STATES = [c(140, 'Vo výstavbe'), c(141, 'Projekt'), c(142, 'Určený na demoláciu')];
const STATE_BY_CONDITION: Record<string, number> = { novostavba: 136, 'ciastocna-rekonstrukcia': 137, rekonstrukcia: 138, povodny: 139 };
export const POSITIONS = [c(21503, 'Suterén'), c(368, 'Prízemie'), c(369, 'Zvýšené prízemie'), c(30826, 'Vyššie poschodie'), c(26103, 'Posledné poschodie'), c(144, 'Podkrovie'), c(143, 'Nadstavba')];
export const OWNERSHIP = [c(344, 'Osobné'), c(340, 'Družstevné'), c(341, 'Firemné'), c(343, 'Obecné'), c(345, 'Štátne'), c(342, 'Nevysporiadané'), c(346, 'Iné')];
export const BUILDING_TYPES = [c(418, 'Tehla'), c(416, 'Panel'), c(420, 'Železobetón'), c(417, 'Skelet'), c(414, 'Tvárnice'), c(411, 'Drevo'), c(415, 'Montovaná'), c(413, 'Kameň'), c(412, 'Hlina'), c(419, 'Zmiešaná'), c(421, 'Kov'), c(422, 'Iná')];
export const GROUND_TYPES = [c(398, 'Rovina'), c(399, 'Prevažne rovný'), c(396, 'Mierne svahovitý'), c(397, 'Svahovitý'), c(401, 'Strmý svah'), c(400, 'Terasovitý'), c(402, 'Iný')];
export const WATER = [c(693, 'Vodovod na pozemku'), c(694, 'Studňa na pozemku'), c(691, 'Voda na pozemku (bez určenia)'), c(695, 'Vodovod v blízkosti'), c(696, 'Studňa v blízkosti'), c(692, 'Voda v blízkosti (bez určenia)'), c(24704, 'Nie je')];
export const ELECTRIC = [c(700, '230 V na pozemku'), c(701, '380 V na pozemku'), c(698, 'Elektrina na pozemku (bez určenia)'), c(702, '230 V v blízkosti'), c(703, '380 V v blízkosti'), c(699, 'Elektrina v blízkosti (bez určenia)'), c(24707, 'Nie je')];
export const GAS = [c(705, 'Na pozemku'), c(706, 'V blízkosti'), c(24709, 'Nie je')];
export const SEWAGE = [c(710, 'Kanalizácia na pozemku'), c(711, 'Septik na pozemku'), c(712, 'Žumpa na pozemku'), c(708, 'Čistička na pozemku'), c(713, 'Kanalizácia v blízkosti'), c(714, 'Septik v blízkosti'), c(709, 'Čistička v blízkosti'), c(24711, 'Nie je')];
export const EQUIP = [c(530, 'Nezariadený'), c(529, 'Čiastočne zariadený'), c(531, 'Kompletne zariadený'), c(20038, 'Holopriestor')];
export const ESTATE = [c(533, 'Balkón'), c(534, 'Loggia'), c(535, 'Terasa'), c(536, 'Predzáhradka'), c(537, 'Garáž'), c(539, 'Garážové miesto'), c(541, 'Vonkajšie parkovanie'), c(540, 'Verejné parkovanie'), c(538, 'Pivnica'), c(543, 'Špajza'), c(544, 'Komora, sklad'), c(545, 'Technická miestnosť'), c(556, 'Výťah')];
export const HEATING = [c(717, 'Ústredné'), c(723, 'Lokálne'), c(722, 'Podlahové'), c(732, 'Radiátory'), c(729, 'Kozub'), c(730, 'Klimatizácia'), c(728, 'Iné'), c(30739, 'Nie je')];
export const HOUSE_TYPES = [c(975, 'Klasický dom'), c(976, 'Rodinná vila'), c(977, 'Bungalov'), c(978, 'Drevený dom'), c(979, 'Zrub'), c(980, 'Dvojgeneračný dom')];
export const TERRITORY = [c(825, 'Intravilán'), c(826, 'Extravilán')];
const ENERGY: Record<string, number> = { A0: 305, A1: 305, A: 305, B: 306, C: 307, D: 308, E: 309, F: 310, G: 20029 };
const NO_ENERGY = 20030;

/** Údaje navyše oproti inzerátu, uložené v crm_listings.nehnutelnosti (0090, kľúče stráži aj databáza). */
export interface NehData {
  category?: number; state?: number; position?: number; ownership?: number; ground_type?: number; equip_type?: number; house_type?: number; territory?: number;
  floors?: number; sublevels?: number; year_built?: number; year_renovated?: number; building_area?: number;
  building_type?: number[]; water?: number[]; electric?: number[]; gas?: number[]; sewage?: number[]; estate?: number[]; heating?: number[];
  no_energy_cert?: boolean; show_street?: boolean; price_note?: string;
  /** Obec, časť a ulica z číselníka portálu. street_id 0 = ulica v číselníku nie je. */
  town_id?: number; part_id?: number; street_id?: number;
}
const SINGLE = {
  category: CATEGORY_GROUPS.flatMap((g) => g.items), state: EXTRA_STATES, position: POSITIONS, ownership: OWNERSHIP, ground_type: GROUND_TYPES,
  equip_type: EQUIP, house_type: HOUSE_TYPES, territory: TERRITORY,
} as const;
const MULTI = { building_type: BUILDING_TYPES, water: WATER, electric: ELECTRIC, gas: GAS, sewage: SEWAGE, estate: ESTATE, heating: HEATING } as const;
const INTS = { floors: ['počet nadzemných podlaží', 1, 100], sublevels: ['počet podzemných podlaží', 0, 20], year_built: ['rok výstavby', 1900, 2030], year_renovated: ['rok rekonštrukcie', 1950, 2030] } as const;
const NONE = new Set([24704, 24707, 24709, 24711, 30739]);

export interface LocationLookup {
  town: (id: number) => { id: number; districtId: number; countyId: number; name: string } | null;
  parts: (town: number) => { id: number; name: string }[];
  streets: (town: number) => { id: number; name: string }[];
}

/** Formulár → údaje. Prázdne pole sa neuloží; povinnosť polí rieši missingForNeh, aby sa dalo uložiť aj rozpracované. */
export function parseNehForm(get: (key: string) => string, all: (key: string) => string[], loc: LocationLookup): { error: string } | { data: NehData } {
  const data: NehData = {};
  const bad: string[] = [];
  for (const key of Object.keys(SINGLE) as (keyof typeof SINGLE)[]) {
    const raw = get(key);
    if (!raw) continue;
    const id = Number(raw);
    if (SINGLE[key].some((x) => x.id === id)) data[key] = id; else return { error: 'Vyberte hodnotu zo zoznamu.' };
  }
  for (const key of Object.keys(MULTI) as (keyof typeof MULTI)[]) {
    const ids = [...new Set(all(key).filter(Boolean).map(Number))];
    if (!ids.every((id) => MULTI[key].some((x) => x.id === id))) return { error: 'Vyberte hodnotu zo zoznamu.' };
    if (ids.length > 1 && ids.some((id) => NONE.has(id))) return { error: 'Možnosť „Nie je“ sa nedá kombinovať s inou.' };
    if (ids.length > 0) data[key] = ids;
  }
  for (const key of Object.keys(INTS) as (keyof typeof INTS)[]) {
    const raw = get(key).replace(/\s/g, '');
    if (!raw) continue;
    const [label, min, max] = INTS[key];
    const v = Number(raw);
    if (Number.isInteger(v) && v >= min && v <= max) data[key] = v; else bad.push(`${label} (${min} až ${max})`);
  }
  const area = get('building_area').replace(/\s/g, '').replace(',', '.');
  if (area) { const v = Number(area); if (Number.isFinite(v) && v > 0 && v < 10_000_000) data.building_area = v; else bad.push('zastavaná plocha'); }
  const note = get('price_note').trim();
  if (note.length > 200) bad.push('poznámka k cene (najviac 200 znakov)'); else if (note) data.price_note = note;
  if (get('no_energy_cert') === '1') data.no_energy_cert = true;
  if (get('show_street') === '1') data.show_street = true;
  if (bad.length > 0) return { error: `Skontrolujte: ${bad.join(', ')}.` };

  const town = Number(get('town_id'));
  if (get('town_id')) {
    if (!loc.town(town)) return { error: 'Vyberte obec zo zoznamu.' };
    data.town_id = town;
    const part = get('part_id');
    if (part) { if (!loc.parts(town).some((p) => p.id === Number(part))) return { error: 'Mestská časť nepatrí k vybranej obci.' }; data.part_id = Number(part); }
    const street = get('street_id');
    if (street) { if (Number(street) !== 0 && !loc.streets(town).some((s) => s.id === Number(street))) return { error: 'Ulica nepatrí k vybranej obci.' }; data.street_id = Number(street); }
  }
  return { data };
}

type Need = 'usable' | 'building_area' | 'land' | 'state' | 'year' | 'energy' | 'position' | 'floor' | 'floors' | 'building_type' | 'ground' | 'media';
const FLAT: Need[] = ['usable', 'state', 'year', 'energy', 'position', 'floor', 'floors', 'building_type'];
const HOUSE: Need[] = ['usable', 'building_area', 'state', 'year', 'energy', 'floors', 'building_type', 'ground', 'media'];
const OBJECT: Need[] = ['usable', 'building_area', 'state', 'year', 'energy', 'floors', 'building_type', 'media'];
const SPACE: Need[] = ['usable', 'state', 'year', 'energy', 'position', 'floor', 'building_type'];
const LAND: Need[] = ['land', 'ground', 'media'];
/** Podmienené povinné polia pre predaj a prenájom podľa kategórie (tabuľka „Povinné podmienené parametre“). */
export function needsFor(category: number): Need[] {
  if (category >= 9 && category <= 18) return FLAT;
  if (category >= 20 && category <= 28) return HOUSE;
  if ((category >= 30 && category <= 44) || category === 30746 || category === 30747) return LAND;
  if (category >= 46 && category <= 53) return SPACE;
  return OBJECT;
}

/** Predvyplnenie formulára z toho, čo Rozia o inzeráte už vie. Uloží sa až po kontrole maklérom. */
export function suggestNeh(ad: Ad): NehData {
  const out: NehData = { ownership: 344 };
  if (ad.property_type === 'byty' && ad.rooms != null && ad.rooms >= 1) out.category = 10 + Math.min(5, Math.floor(ad.rooms));
  if (ad.property_type === 'domy') out.category = 20;
  if (ad.floor != null) out.position = ad.floor < 0 ? 21503 : ad.floor === 0 ? 368 : 30826;
  return out;
}

export interface NehPhoto { id: string; is_ai: boolean; is_visual: boolean }
export interface NehBranch { id: string; name: string; city: string; street: string | null; zip: string | null; phone: string | null; email: string | null }
export interface NehBroker { id: string; full_name: string; email: string | null; phone: string | null; branch: NehBranch | null }
export interface NehAd extends Ad { nehnutelnosti: NehData | null }

const phoneOk = (v: string | null | undefined) => (v ?? '').replace(/\D/g, '').length >= 5;
const mailOk = (v: string | null | undefined) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v ?? '');
export const energyCode = (ad: NehAd): number | null => (ad.energy_class ? (ENERGY[ad.energy_class] ?? null) : ad.nehnutelnosti?.no_energy_cert ? NO_ENERGY : null);
const stateCode = (ad: NehAd): number | null => ad.nehnutelnosti?.state ?? (ad.condition ? (STATE_BY_CONDITION[ad.condition] ?? null) : null);

export interface Missing { ad: string[]; form: string[]; broker: string[] }
export const missingCount = (m: Missing) => m.ad.length + m.form.length + m.broker.length;

/** Čo portál vyžaduje a inzerátu chýba, rozdelené podľa miesta, kde sa to dopĺňa. */
export function missingForNeh(a: NehAd, photos: number, broker: NehBroker | null, loc: LocationLookup): Missing {
  const d = a.nehnutelnosti ?? {};
  const ad: string[] = [];
  const form: string[] = [];
  if (!a.description?.trim()) ad.push('popis');
  if (a.price == null && !a.price_on_request) ad.push('cena');
  if (photos === 0) ad.push('aspoň jedna fotka');
  if (!a.property_type) ad.push('typ nehnuteľnosti');
  const needs = d.category == null ? [] : needsFor(d.category);
  if (d.category == null) form.push('druh nehnuteľnosti');
  else if (a.property_type && !categoriesFor(a.property_type).some((g) => g.items.some((x) => x.id === d.category))) form.push('druh nehnuteľnosti (nesedí s typom inzerátu)');
  const town = d.town_id == null ? null : loc.town(d.town_id);
  if (!town) form.push('obec');
  else {
    if (d.street_id == null && loc.streets(town.id).length > 0) form.push('ulica');
    if (d.show_street && !d.street_id) form.push('ulica (má sa zobraziť, ale nie je vybraná)');
  }
  if (d.ownership == null) form.push('vlastníctvo');
  const check: Record<Need, () => void> = {
    usable: () => { if (!a.area_m2) ad.push('úžitková plocha'); },
    land: () => { if (!a.land_area_m2) ad.push('plocha pozemku'); },
    floor: () => { if (a.floor == null) ad.push('poschodie'); },
    state: () => { if (stateCode(a) == null) ad.push('stav'); },
    energy: () => { if (energyCode(a) == null) form.push('energetická trieda (alebo označte, že certifikát nie je)'); },
    building_area: () => { if (!d.building_area) form.push('zastavaná plocha'); },
    year: () => { if (d.year_built == null) form.push('rok výstavby'); },
    position: () => { if (d.position == null) form.push('poloha v budove'); },
    floors: () => { if (d.floors == null) form.push('počet nadzemných podlaží'); },
    building_type: () => { if (!d.building_type?.length) form.push('typ stavby'); },
    ground: () => { if (d.ground_type == null) form.push('terén pozemku'); },
    media: () => {
      if (!d.water?.length) form.push('voda');
      if (!d.electric?.length) form.push('elektrina');
      if (!d.gas?.length) form.push('plyn');
      if (!d.sewage?.length) form.push('kanalizácia');
    },
  };
  for (const n of needs) check[n]();
  return { ad, form, broker: missingBroker(broker) };
}

/** Portál potrebuje aj kontakt makléra a celú adresu jeho pobočky. */
export function missingBroker(b: NehBroker | null): string[] {
  if (!b) return ['maklér inzerátu'];
  const out: string[] = [];
  if (!phoneOk(b.phone)) out.push('telefón makléra');
  if (!mailOk(b.email)) out.push('e-mail makléra');
  if (!b.branch) return [...out, 'pobočka makléra'];
  const p = b.branch;
  const gaps = [!splitAddress(p.street) && 'ulica a číslo', !p.zip && 'PSČ', !phoneOk(p.phone) && 'telefón', !mailOk(p.email) && 'e-mail'].filter(Boolean);
  return gaps.length > 0 ? [...out, `pobočka ${p.name}: ${gaps.join(', ')}`] : out;
}

/** „Podhora 1330/48“ → ulica a číslo zvlášť. Bez čísla vráti null. */
export function splitAddress(v: string | null): { street: string; number: string } | null {
  const m = /^(.*\S)\s+(\d+\s*[a-z]?(?:\s*\/\s*\d+\s*[a-z]?)?)$/i.exec((v ?? '').trim());
  return m ? { street: m[1]!.replace(/,$/, ''), number: m[2]!.replace(/\s/g, '') } : null;
}

/** „Ing. Ján Vzor, PhD.“ → tituly, meno a priezvisko (portál ich chce zvlášť). */
export function splitName(full: string): { before: string | null; first: string | null; last: string; after: string | null } {
  const [main = '', ...rest] = full.trim().split(',');
  const words = main.trim().split(/\s+/).filter(Boolean);
  const before: string[] = [];
  while (words.length > 1 && words[0]!.endsWith('.')) before.push(words.shift()!);
  const last = words.pop() ?? full.trim();
  return { before: before.join(' ') || null, first: words.join(' ') || null, last, after: rest.join(',').trim() || null };
}

export type PhotoUrl = (photo: NehPhoto) => string;
/** Inzerát v tvare importu portálu. Volá sa len pre úplný inzerát (missingForNeh je prázdne). */
export function buildNehAd(a: NehAd, photos: NehPhoto[], loc: LocationLookup, photoUrl: PhotoUrl): Record<string, unknown> {
  const d = a.nehnutelnosti ?? {};
  const town = loc.town(d.town_id!)!;
  const street = d.street_id ? loc.streets(town.id).find((s) => s.id === d.street_id)?.name : undefined;
  const has = new Set(needsFor(d.category!));
  const building = !has.has('land');
  const rent = a.transaction === 'prenajom';
  const opt = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && !(Array.isArray(v) && v.length === 0)));
  // Pri „cene dohodou“ sa skutočná suma portálu neposiela.
  const price = a.price_on_request ? 0 : (a.price ?? 0);
  return {
    source_id: a.id,
    category: d.category,
    transaction: rent ? 123 : 127,
    title: a.title,
    description: a.description,
    price,
    units: rent ? 149 : 147,
    price_by_agreement: a.price_on_request,
    currency: 167,
    // Schéma vyžaduje všetky tri plochy vždy; čo sa druhu netýka, je 0.
    usable_area: building ? (a.area_m2 ?? 0) : 0,
    building_area: building ? (d.building_area ?? 0) : 0,
    land_area: a.land_area_m2 ?? 0,
    // Ulica je povinná a číslo domu sa neposiela. Na portáli sa ukáže, len keď to maklér povolil.
    street: street ?? '',
    show_street: Boolean(street && d.show_street),
    location: { state_id: 1, county_id: town.countyId, district_id: town.districtId, region_id: town.id, ...opt({ citypart_id: d.part_id }), street_id: d.street_id ?? 0 },
    images: photos.map((p) => ({ url: photoUrl(p), ...(p.is_ai || p.is_visual ? { flags: [...(p.is_ai ? ['ai'] : []), ...(p.is_visual ? ['visualization'] : [])] } : {}) })),
    availability: a.status === 'rezervovany' ? 242 : 30822,
    ownership: d.ownership,
    client_created_at: new Date(a.created_at).toISOString(),
    client_updated_at: new Date(a.updated_at).toISOString(),
    ...opt({
      note_to_price: d.price_note,
      ground_type: has.has('ground') ? d.ground_type : undefined,
      territory: building ? undefined : d.territory,
    }),
    ...(building ? opt({
      real_estate_state: stateCode(a),
      year_of_construction: d.year_built,
      year_of_last_reconstruction: d.year_renovated,
      building_energy_rating_certificate: energyCode(a),
      building_type: d.building_type,
      number_of_overhead_floors: d.floors,
      number_of_sublevels: d.sublevels,
      position: has.has('position') ? d.position : undefined,
      floor: has.has('floor') ? a.floor : undefined,
      rooms_count: a.rooms != null && Number.isInteger(a.rooms) ? a.rooms : undefined,
      equip_type: d.equip_type,
      estate_equipment: d.estate,
      heating_system: d.heating,
      type_of_house: d.category! >= 20 && d.category! <= 24 ? d.house_type : undefined,
    }) : {}),
    ...(has.has('media') ? { extra: opt({ water: d.water, electric: d.electric, gas: d.gas, sewage: d.sewage }) } : {}),
  };
}

export interface FeedRow { ad: NehAd; photos: NehPhoto[]; broker: NehBroker | null }
export interface Feed { feed: Record<string, unknown>[]; sent: string[]; skipped: { id: string; missing: string[] }[] }

/** Celý súbor pre portál: pobočky → makléri → inzeráty. Neúplný inzerát sa vynechá, ostatné tým nespadnú. */
export function buildFeed(rows: FeedRow[], loc: LocationLookup, photoUrl: PhotoUrl): Feed {
  const offices = new Map<string, { office: Record<string, unknown>; users: Map<string, { user: Record<string, unknown>; advertisements: Record<string, unknown>[] }> }>();
  const sent: string[] = [];
  const skipped: Feed['skipped'] = [];
  for (const { ad, photos, broker } of rows) {
    const m = missingForNeh(ad, photos.length, broker, loc);
    if (missingCount(m) > 0) { skipped.push({ id: ad.id, missing: [...m.ad, ...m.form, ...m.broker] }); continue; }
    const b = broker!;
    const p = b.branch!;
    if (!offices.has(p.id)) {
      const address = splitAddress(p.street)!;
      offices.set(p.id, {
        office: { source_id: p.id, name: p.name, phone: p.phone, email: p.email, city: p.city, zip: p.zip!.replace(/\s/g, ''), street: address.street, street_number: address.number, contact_person: null },
        users: new Map(),
      });
    }
    const users = offices.get(p.id)!.users;
    if (!users.has(b.id)) {
      const n = splitName(b.full_name);
      users.set(b.id, { user: { source_id: b.id, first_name: n.first, last_name: n.last, degree_before: n.before, degree_after: n.after, phone: b.phone, email: b.email }, advertisements: [] });
    }
    users.get(b.id)!.advertisements.push(buildNehAd(ad, photos, loc, photoUrl));
    sent.push(ad.id);
  }
  return { feed: [...offices.values()].map((o) => ({ office: o.office, user_data: [...o.users.values()] })), sent, skipped };
}
