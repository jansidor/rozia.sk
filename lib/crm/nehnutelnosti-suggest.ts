import type { Ad } from './ads';
import { CONDITIONS, ENERGY_CLASSES } from './ads';
import {
  BUILDING_TYPES, CATEGORY_GROUPS, ELECTRIC, EQUIP, EXTRA_STATES, GAS, GROUND_TYPES, HOUSE_TYPES, OWNERSHIP, POSITIONS, TERRITORY,
  categoriesFor, needsFor, type LocationLookup, type NehData,
} from './nehnutelnosti';
import type { StoredLv } from './lv';
import { splitAddress as splitFull, type WorksheetData } from './worksheets';

/**
 * Návrh údajov pre Nehnutelnosti.sk z toho, čo Rozia už má: inzerát a jeho text, nábor, pracovný list a list vlastníctva.
 * Nič sa neukladá samo, maklér návrh skontroluje a uloží. Pri každom poli sa vracia zdroj.
 * Pravidlo: čo nie je jednoznačné, ostane prázdne. Keď si dva zdroje odporujú, pole ostane prázdne a ukáže sa, čo ktorý hovorí.
 * Text inzerátu číta len tento kód (žiadna AI), po vetách; veta so slovami ako „bez“, „možnosť“ či „príprava“ sa neberie.
 */
export interface AdFill { area_m2?: number; land_area_m2?: number; floor?: number; condition?: string; energy_class?: string }
export const AD_FILL = ['area_m2', 'land_area_m2', 'floor', 'condition', 'energy_class'] as const;
export type SuggestKey = keyof NehData | keyof AdFill;
export interface Suggestion { data: NehData; ad: AdFill; from: Partial<Record<SuggestKey, string>>; notes: Partial<Record<SuggestKey, string>> }

export interface Town { id: number; name: string; district: string }
/** Hľadanie v číselníku lokalít (lib/crm/nehnutelnosti-locations.ts). Oddelené, aby sa tento súbor nedotýkal veľkého súboru s údajmi. */
export interface Places extends LocationLookup {
  townsNamed: (name: string) => Town[];
  partNamed: (name: string) => { town: Town; part: { id: number; name: string } } | null;
  streetNamed: (town: number, street: string | null) => { id: number; name: string } | null;
}
export interface Sources { ad: Ad; address?: string | null; worksheet?: WorksheetData | null; lv?: StoredLv | null; owners?: string[] }

/** Bez diakritiky a malými písmenami, dĺžka textu sa nemení (poloha zhody sedí s pôvodným textom). */
const fold = (s: string): string => [...s.normalize('NFC')].map((ch) => (ch === '²' ? '2' : ch.length > 1 ? ch : (ch.normalize('NFD')[0] ?? ch).toLowerCase()[0] ?? ch)).join('');

interface Sentence { raw: string; f: string }
export function sentences(text: string): Sentence[] {
  return text.normalize('NFC').split(/[\n\r;!?•✓|]+|\.(?=\s*[A-ZÁČĎÉÍĽĹŇÓŔŠŤÚÝŽ„•]|\s*$)/u).map((s) => s.trim()).filter(Boolean).map((raw) => ({ raw, f: fold(raw) }));
}
const UNSURE = /\b(bez|nie je|nie su|nema\w*|chyba\w*|moznost\w*|mozn[eay]|mozno|da sa|pripraven\w*|priprav[auy]\w*|predpriprav\w*|planovan\w*|navrhovan\w*|buduc\w*|dokup\w*|dosiahne\w*|v okoli|v (?:tesnej |bezprostrednej )?blizkosti|nedaleko|susedn\w*|projekt\w*)\b/;

const PRICE = /(?:€|\beur)/;
const NUM = String.raw`(\d{1,3}(?:[ .]\d{3})+|\d{1,7})(?:[.,](\d{1,2}))?`;
const toNumber = (whole: string, dec?: string): number => Number(`${whole.replace(/[ .]/g, '')}${dec ? `.${dec}` : ''}`);

const labelOf = (key: SuggestKey, v: unknown): string => {
  const lists: Partial<Record<SuggestKey, { id: number; label: string }[]>> = {
    category: CATEGORY_GROUPS.flatMap((g) => g.items), state: EXTRA_STATES, position: POSITIONS, ownership: OWNERSHIP, ground_type: GROUND_TYPES, equip_type: EQUIP,
    house_type: HOUSE_TYPES, territory: TERRITORY, building_type: BUILDING_TYPES, electric: ELECTRIC, gas: GAS,
  };
  const one = Array.isArray(v) ? v[0] : v;
  return lists[key]?.find((x) => x.id === one)?.label ?? CONDITIONS.find((x) => x.value === one)?.label ?? String(one).replace('.', ',');
};

const WS = 'pracovný list';
const LV = 'list vlastníctva';
const AD = 'údaje inzerátu';
const MANDATE = 'nábor';
const quote = (s: Sentence, at: number, len: number): string => {
  let a = Math.max(0, at - 18), b = Math.min(s.raw.length, at + len + 18);
  // Úryvok končí na celých slovách.
  while (a > 0 && a < at && /\S/.test(s.raw[a - 1]!)) a++;
  while (b < s.raw.length && b > at + len && /\S/.test(s.raw[b]!)) b--;
  return `text inzerátu: „${a > 0 ? '…' : ''}${s.raw.slice(a, b).trim()}${b < s.raw.length ? '…' : ''}“`;
};

/** Kandidáti na jednu hodnotu: rovnaké sa spoja, rôzne si odporujú. */
class Bag {
  private one = new Map<SuggestKey, { v: unknown; from: string }[]>();
  private said = new Map<SuggestKey, string>();
  private many = new Map<SuggestKey, { v: number; from: string }[]>();
  add(key: SuggestKey, v: unknown, from: string) { this.one.set(key, [...(this.one.get(key) ?? []), { v, from }]); }
  plus(key: SuggestKey, v: number, from: string) { this.many.set(key, [...(this.many.get(key) ?? []), { v, from }]); }
  has(key: SuggestKey) { return this.one.has(key) || this.many.has(key); }
  note(key: SuggestKey, text: string) { this.said.set(key, text); }
  finish(): { values: Partial<Record<SuggestKey, unknown>>; from: Suggestion['from']; notes: Suggestion['notes'] } {
    const values: Partial<Record<SuggestKey, unknown>> = {}, from: Suggestion['from'] = {}, notes: Suggestion['notes'] = Object.fromEntries(this.said);
    for (const [key, list] of this.one) {
      const distinct = [...new Map(list.map((x) => [JSON.stringify(x.v), x])).values()];
      if (distinct.length === 1) { values[key] = distinct[0]!.v; from[key] = distinct[0]!.from; }
      else notes[key] = `Údaje sa líšia: ${distinct.slice(0, 3).map((x) => `${labelOf(key, x.v)} (${x.from})`).join(', ')}`;
    }
    for (const [key, list] of this.many) {
      const ids = [...new Map(list.map((x) => [x.v, x])).values()];
      values[key] = ids.map((x) => x.v);
      from[key] = [...new Set(ids.map((x) => x.from))].slice(0, 3).join(', ');
    }
    return { values, from, notes };
  }
}

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : typeof v === 'string' ? [v] : []);
const num = (v: unknown): number | null => { const s = str(v).replace(/\s/g, '').replace(',', '.'); return /^\d{1,8}(\.\d+)?$/.test(s) ? Number(s) : null; };
const year = (n: number | null): n is number => n != null && Number.isInteger(n) && n >= 1900 && n <= 2030;
const area = (n: number | null): n is number => n != null && n > 0 && n < 10_000_000;

function fromWorksheet(b: Bag, w: WorksheetData, type: string | null, notes: Suggestion['notes']) {
  const built = num(w.vek);
  if (year(built)) b.add('year_built', built, WS);
  const mat = str(w.material);
  const code = mat === 'panel' ? 416 : mat === 'tehla' ? 418 : mat === 'železobetón' ? 420 : mat === 'drevo' ? 411 : material(fold(str(w.material__ine)));
  if (code) b.add('building_type', [code], WS);
  const own = str(w.vlastnictvo);
  if (own) b.add('ownership', own.includes('družstevné') ? 340 : 344, WS);
  const cond = { 'pôvodný': 'povodny', 'čiastočne zrekonštruovaný': 'ciastocna-rekonstrukcia', 'kompletne zrekonštruovaný': 'rekonstrukcia', 'novostavba (max. 5 rokov)': 'novostavba' }[str(w.stav)];
  if (cond) b.add('condition', cond, WS);

  const floor = num(w.poschodie), of = num(w.poschodi);
  if (floor != null && Number.isInteger(floor) && floor <= 100) b.add('floor', floor, WS);
  if (floor != null && of != null && floor > 0 && floor === of) b.add('position', 26103, WS);
  // „Z poschodí“ nemusí rátať prízemie, portál chce všetky nadzemné podlažia: ukáže sa, ale nevyplní.
  if (of != null) notes.floors = `V pracovnom liste je poschodí: ${of}. Prízemie sa ráta tiež.`;
  const storeys = num(w.podlazia);
  const cellar = num(w.exterier__pivnica) || arr(w.sucast).includes('pivnica');
  if (storeys && Number.isInteger(storeys) && storeys <= 100) { if (cellar) notes.floors = `V pracovnom liste je podlaží: ${storeys}, dom má aj pivnicu. Uveďte len nadzemné.`; else b.add('floors', storeys, WS); }

  if (area(num(w.plocha_zastavana))) b.add('building_area', num(w.plocha_zastavana), WS);
  const land = num(w.plocha_pozemku) ?? num(w.vymera) ?? num(w.pozemok);
  if (area(land)) b.add('land_area_m2', land, WS);
  if ((type === 'komercnepriestory' || type === 'stavby') && area(num(w.plocha))) b.add('area_m2', num(w.plocha), WS);
  else {
    const other = num(w.plocha) ? `obytná plocha ${str(w.plocha)} m²` : num(w.plocha_podlahova) ? `podlahová plocha ${str(w.plocha_podlahova)} m²` : null;
    if (other) notes.area_m2 = `V pracovnom liste je ${other}.`;
  }

  for (const [k, id] of [['balkon', 533], ['loggia', 534], ['terasa', 535], ['pivnica', 538]] as const) if ((num(w[`exterier__${k}`]) ?? 0) > 0) b.plus('estate', id, WS);
  const parts = arr(w.sucast), parking = arr(w.parkovanie), heat = arr(w.kurenie);
  if (parts.includes('pivnica')) b.plus('estate', 538, WS);
  if (parts.includes('komora')) b.plus('estate', 544, WS);
  if (str(w.vytah) === 'áno') b.plus('estate', 556, WS);
  if (parking.includes('garáž') || ['vstavaná', 'voľne stojaca'].includes(str(w.garaz))) b.plus('estate', 537, WS);
  if (parking.includes('garážové státie')) b.plus('estate', 539, WS);
  if (heat.includes('ústredné') || heat.includes('centrálne')) b.plus('heating', 717, WS);
  if (heat.includes('lokálne')) b.plus('heating', 723, WS);
  if (parts.includes('krb')) b.plus('heating', 729, WS);
  if (parts.includes('klimatizácia')) b.plus('heating', 730, WS);

  if (type === 'pozemky') {
    const slope = { rovina: 398, 'mierny svah': 396, 'väčší svah': 397 }[str(w.sklon)];
    if (slope) b.add('ground_type', slope, WS);
    const net = arr(w.siete);
    if (net.includes('prípojka vody')) b.plus('water', 693, WS);
    if (net.includes('studňa')) b.plus('water', 694, WS);
    if (net.includes('kanalizácia')) b.plus('sewage', 710, WS);
    if (net.includes('zemný plyn')) b.add('gas', [705], WS);
    if (net.includes('el. energia')) b.add('electric', [698], WS);
    const use = arr(w.ucel);
    if (use.length === 1) { const c = { 'rodinný dom': 30, 'obytný dom': 32, 'priemyselný objekt': 35, 'rekreačná zástavba (chata)': 31 }[use[0]!]; if (c) b.add('category', c, WS); }
  }
  if (type === 'domy') {
    const sewer = { 'verejná kanalizácia': 710, septik: 711, 'vlastná čistička': 708 }[str(w.kanalizacia)];
    if (sewer) b.plus('sewage', sewer, WS);
    if (parts.includes('studňa')) b.plus('water', 694, WS);
    if (heat.includes('zemný plyn')) b.add('gas', [705], WS);
  }
  if (type === 'komercnepriestory') { const c = { 'kancelária': 46, 'predajňa': 47, 'výrobný priestor': 50, sklad: 49 }[str(w.druh)]; if (c && str(w.umiestnenie) !== 'samostatne') b.add('category', c, WS); }
  if (type === 'stavby') { const c = { 'areál': 68, 'historický objekt': 67, hotel: 65, motel: 65 }[str(w.druh)]; if (c) b.add('category', c, WS); }
}

/** Materiál z poľa „iné“ v pracovnom liste. */
function material(f: string): number | null {
  if (!f) return null;
  const kinds: [number, RegExp][] = [
    [416, /panel/], [418, /tehl/], [414, /tvarnic|porobeton|ytong|porfix/], [411, /drev|zrub/], [415, /montovan/], [413, /kamen/], [417, /skelet/], [419, /zmies/],
  ];
  const hit = kinds.filter(([, r]) => r.test(f));
  return hit.length === 1 ? hit[0]![0] : null;
}
const HOUSE_WORD = String.raw`(?:\w+[ -]){0,2}(?:byt|dom|stavb|nehnutelnost|bytovk)`;
const BUILT = String.raw`(?:postaven\w*|obvodov\w+ (?:mur\w*|konstrukci\w*|sten\w*)|nosn\w+ (?:mur\w*|konstrukci\w*|sten\w*)|konstrukcia domu)[^,]{0,32}?`;
const MATERIAL: [number, RegExp][] = [
  [416, new RegExp(String.raw`\bpanelov\w+ ${HOUSE_WORD}|\bpanelak`)],
  [418, new RegExp(String.raw`\btehlov\w+ ${HOUSE_WORD}|\b${BUILT}\btehl\w*`)],
  [414, new RegExp(String.raw`\b${BUILT}(?:tvarnic|porobeton|ytong|porfix)\w*`)],
  [411, new RegExp(String.raw`\bdrevostavb\w*|\bdrevodom\w*|\bdrevenic\w*|\bdreven\w+ (?:rodinn\w+ )?dom\w*`)],
  [415, new RegExp(String.raw`\bmontovan\w+ (?:rodinn\w+ )?dom\w*`)],
];

const WORD_NUMBER: Record<string, number> = { jedno: 1, dvoj: 2, troj: 3, stvor: 4, styri: 4, pat: 5, sest: 6, sedem: 7, osem: 8, dve: 2, dvoch: 2, dva: 2, tri: 3, troch: 3, styroch: 4 };

function fromText(b: Bag, ad: Ad) {
  const type = ad.property_type;
  const flat = type === 'byty', house = type === 'domy', land = type === 'pozemky', space = type === 'komercnepriestory';
  const title = sentences(ad.title);
  const all = [...title, ...sentences(ad.description ?? '')];
  type Find = { s: Sentence; m: RegExpExecArray };
  /** Zhody v jednoznačných vetách. `not` = veta hovorí o niečom inom než o nehnuteľnosti. */
  const find = (r: RegExp, not?: RegExp, unsure = true): Find[] => all.flatMap((s) => { const m = r.exec(s.f); return m && !(unsure && UNSURE.test(s.f)) && !not?.test(s.f) ? [{ s, m }] : []; });
  const src = ({ s, m }: Find) => quote(s, m.index, m[0].length);
  const single = (key: SuggestKey, v: unknown, r: RegExp, not?: RegExp, unsure = true) => { for (const x of find(r, not, unsure)) b.add(key, v, src(x)); };
  const multi = (key: SuggestKey, v: number, r: RegExp, not?: RegExp) => { const x = find(r, not)[0]; if (x) b.plus(key, v, src(x)); };
  const number = (key: SuggestKey, r: RegExp, ok: (n: number) => boolean, not?: RegExp) => {
    for (const x of find(new RegExp(r.source, 'i'), not, false)) { const n = toNumber(x.m[1]!, x.m[2]); if (ok(n)) b.add(key, n, src(x)); }
  };

  // Druh: rozhoduje názov, v popise býva spomenuté aj okolie.
  const t = fold(ad.title);
  if (flat) {
    const special = /\bdvojgarson/.test(t) ? 10 : /\bgarson/.test(t) ? 9 : /\bmezonet/.test(t) ? 18 : /\bapartman/.test(t) ? 16 : /\bloft/.test(t) ? 17 : null;
    const inTitle = /(\d)\s*[-–.]?\s*izb/.exec(t);
    if (special) b.add('category', special, 'názov inzerátu');
    else if (ad.rooms != null && ad.rooms >= 1 && Number.isInteger(ad.rooms)) b.add('category', 10 + Math.min(5, ad.rooms), AD);
    else if (inTitle && Number(inTitle[1]) >= 1) b.add('category', 10 + Math.min(5, Number(inTitle[1])), 'názov inzerátu');
  }
  if (house) {
    if (/\bzahradn\w+ chat/.test(t)) b.add('category', 28, 'názov inzerátu');
    else if (/\bchalup/.test(t)) b.add('category', 27, 'názov inzerátu');
    else if (/\bchat|\bdrevenic|\bzrub/.test(t)) b.add('category', 26, 'názov inzerátu');
    else if (/\bdom\w*|\brd\b|\bbungalov|\bvil[ay]\b/.test(t)) b.add('category', 20, 'názov inzerátu');
    else { const x = find(/\brodinn\w+ dom\w*|\bbungalov\w*/, undefined, false)[0]; if (x) b.add('category', 20, src(x)); }
  }
  if (land && !b.has('category')) {
    const x = find(/\b(?:pozem\w*|vystavb\w*|stavb\w*)[^,]{0,25}\brodinn\w+ dom\w*/)[0];
    if (x) b.add('category', 30, src(x)); else if (/\bzahrad[ay]\b/.test(t) && !/pozem/.test(t)) b.add('category', 37, 'názov inzerátu');
  }
  if (space) { const hits = ([[46, /\bkancelar/], [47, /\bobchodn\w+ priestor/], [49, /\bskladov\w+ priestor/], [50, /\bvyrobn\w+ (?:priestor|hal)/]] as const).filter(([, r]) => r.test(t)); if (hits.length === 1) b.add('category', hits[0]![0], 'názov inzerátu'); }

  single('ownership', 344, /\bosobn\w+ vlastnictv\w*/); single('ownership', 340, /\bdruzstevn\w+ (?:byt|vlastnictv)\w*/, /osobn\w+/);

  if (land || house) {
    // Terén: „rovinatý, vzadu svahovitý“ dá dve hodnoty, teda žiadnu.
    const ground: [number, string][] = [];
    let partly: string | null = null;
    for (const s of all) {
      if (!/\bteren|\bpozem|\bcharakter/.test(s.f) || UNSURE.test(s.f)) continue;
      const hits: [number, RegExp][] = [[399, /\b(?:prevazne|takmer) rovin\w*/], [398, /(?<!prevazne |takmer )\brovinat\w*|\brovny pozem\w*/], [396, /\bmiern\w+ (?:svah\w*)/], [397, /(?<!mierne |mierny |miernom )\bsvah\w*/]];
      for (const [id, r] of hits) { const m = r.exec(s.f); if (!m) continue; const q = quote(s, m.index, m[0].length); if (/\bcast\w*|\btretin\w*|\bpolovic\w*|\bvzadu|\bmiestami/.test(s.f)) partly ??= q; else ground.push([id, q]); }
    }
    // Údaj len o časti pozemku nehovorí, aký je celý.
    if (partly) b.note('ground_type', `Terén je opísaný len pre časť pozemku (${partly}).`); else for (const [id, q] of ground) b.add('ground_type', id, q);
    media(b, all, land);
  }
  number('land_area_m2', new RegExp(land ? String.raw`\b(?:vymer\w*|rozloh\w*|ploch\w+ pozemku|pozem\w+)\D{0,14}?${NUM} ?m2` : String.raw`\b(?:pozem\w+ (?:s |o )?(?:celkov\w+ )?(?:vymer\w*|rozloh\w*)|ploch\w+ pozemku|pozemok)\W{0,4}${NUM} ?m2`), area, flat || space ? /./ : /\bpod (?:dom|dreven)|\bpodiel|\bzahrad|\bspolocn/);
  if (land) { single('territory', 825, /\bintravilan\w*/); single('territory', 826, /\bextravilan\w*/); return; }

  const other = /\bgaraz\w* (?:bol|je|postav)|\bpristavb|\bhospodarsk|\bstrech|\bkotol|\bokn|\bfasad/;
  for (const r of [/\brok\w* (?:vystavby|kolaudacie|postavenia)\W{0,4}(\d{4})\b/, /\b(?:postaven\w*|s ?kolaudovan\w*|kolaudaci\w*|novostavb\w*|dom\w*|vystavb\w*) (?:(?:bol\w*|je) )?(?:v|z|od) (?:roku?|r\.) ?(\d{4})\b/]) number('year_built', r, year, other);
  number('year_renovated', /\b(?:rekonstrukci\w*|zrekonstruovan\w*) (?:(?:bola|prebehla) )?(?:v|z) (?:roku?|r\.) ?(\d{4})\b/, year, /kupeln|kuchyn|strech|\bokn|rozvod|fasad|bytov\w+ dom|ciastocn/);

  for (const [id, r] of MATERIAL) for (const x of find(r, undefined, false)) b.add('building_type', [id], src(x));
  for (const x of find(/\b(\d{1,2}|jedno|dvoj|troj|stvor|pat|sest|sedem|osem)[- ]?podlazn\w*/, /\bpristavb/)) b.add('floors', Number(x.m[1]) || WORD_NUMBER[x.m[1]!], src(x));
  for (const x of find(/\b(\d{1,2}|dva|dve|dvoch|tri|troch|styri|styroch) nadzemn\w+ podlaz\w*/)) b.add('floors', Number(x.m[1]) || WORD_NUMBER[x.m[1]!], src(x));

  if (flat || space) {
    for (const r of [/\bna (\d{1,2})\. ?poschod\w*/, /\bposchodie ?[:–-] ?(\d{1,2})\b/]) for (const x of find(r, /pivni|susedi/, false)) b.add('floor', Number(x.m[1]), src(x));
    const ground = find(/\b(?:byt|garson|kancelar|priestor|m2)[^,]{0,60}? na (?:zvysenom )?prizem\w*/, /pivni|predajn|zariaden/, false)[0];
    if (ground) { b.add('floor', 0, src(ground)); if (/zvysenom/.test(ground.m[0])) b.add('position', 369, src(ground)); }
    single('position', 26103, /\b(?:posledn|najvyss)\w+ poschod\w*/); single('position', 144, /\bpodkrovn\w+ byt\w*/);
  } else {
    number('building_area', new RegExp(String.raw`\bzastavan\w+ ploch\w*\D{0,20}?${NUM} ?m2`), area, /garaz/);
    single('state', 140, /\bholodom\w*|\brozostavan\w*|\bhrub\w+ stavb\w*/, undefined, false);
    single('house_type', 977, /\bbungalov\w*/); single('house_type', 980, /\bdvojgeneracn\w*/); single('house_type', 976, /\brodinn\w+ vil\w*/); single('house_type', 979, /\bzrub\w*/); single('house_type', 978, /\bdrevodom\w*|\bdrevostavb\w*/, undefined, false);
  }
  number('area_m2', new RegExp(String.raw`\b(?:uzitkov\w+ ploch\w*${flat ? String.raw`|(?:byt\w*|garson\w*)(?: s| o| ma)? (?:vymer\w*|rozloh\w*)` : ''})\D{0,16}?${NUM} ?m2`), area, /garaz|pivni/);

  const notWhole = /kupeln|kuchyn|bytov\w+ dom|bytovk|budov|strech|\bokn|strop|rozvod|interier/;
  const subject = flat ? /\bbyt|\bgarson|^povodny stav|^stav/ : /\bdom|\bnehnutelnost|\bchat|\bpriestor|^povodny stav|^stav/;
  for (const [v, r] of [['povodny', /\bpovodn\w+ (?:technick\w+ )?stav\w*|\bstav ?: ?povodn\w*/], ['ciastocna-rekonstrukcia', /\bciastocn\w+ (?:rekonstrukci|zrekonstruovan)\w*/],
    ['rekonstrukcia', /\b(?:kompletn|celkov)\w+ (?:rekonstrukci|zrekonstruovan)\w*/], ['novostavba', /\bnovostavb\w*/]] as const) {
    for (const x of find(r, v === 'novostavba' ? /\bokol|\bulic|\bsidlisk/ : notWhole)) if (v === 'novostavba' || subject.test(x.s.f)) b.add('condition', v, src(x));
  }

  for (const [id, r] of [[530, /\bnezariaden\w*/], [529, /\bciastocne zariaden(?:y|eho|om)\b/], [531, /\b(?:kompletne|plne) zariaden(?:y|eho|om)\b/], [20038, /\bholobyt\w*|\bholopriestor\w*/]] as const) single('equip_type', id, r, /kuchyn|kupeln/);
  if (find(/\bbez (?:energetick\w+ )certifik\w*|\benergetick\w+ certifikat\w* (?:nie je|nebol|chyba|nema)/, undefined, false).length > 0) b.add('no_energy_cert', true, 'text inzerátu');
  for (const x of find(/\benergetick\w+ (?:trieda|triedy|certifikat\w*)\W{0,4}(?:triedy?\W{0,3})?(a0|a1|[a-g])\b(?!\.)/)) b.add('energy_class', x.m[1]!.toUpperCase(), src(x));

  multi('heating', 717, /\bustredn\w+ (?:kuren|vykurov)\w*|\b(?:kuren|vykurov)\w* ?:? ustredn\w*/);
  multi('heating', 722, /\bpodlahov\w+ (?:kuren|vykurov)\w*|\b(?:kuren|vykurov)\w* ?:? podlahov\w*/);
  multi('heating', 732, /\bradiator\w*/, /rebrik/); multi('heating', 729, /\bkrb(?:om|y|u)?\b|\bkozub\w*/); multi('heating', 730, /\bklimatizaci\w*/);
  const extras: [number, RegExp][] = [[533, /\bbalkon(?:om|a|e|u)?\b/], [534, /\blogg?i[aeou]u?\b|\blodzi\w*/], [535, /\bteras(?:a|u|ou|e|y)\b/], [536, /\bpredzahradk\w*/], [537, /\bgaraz(?:ou|e|i|u|a)?\b/], [539, /\bgarazov\w+ (?:stat|miest)\w*/],
    [538, /\bpivni(?:c|cn)\w*/], [543, /\bspajz\w*/], [544, /\bkomor(?:a|u|ou|y|e)\b/], [545, /\btechnick\w+ miestnos\w*/], [556, /\bvytah\w*/]];
  // Garáž pri byte sa často predáva zvlášť, preto len keď text hovorí, že k bytu patrí.
  for (const [id, r] of extras) if (!(flat && id === 537)) multi('estate', id, r, /\b(?:na|pre) (?:vystavbu|stavbu|umiestnenie|garaz(?!ov))/);
  if (flat) { const x = find(/\bgaraz(?:ou|e|i|u|a)?\b/).find((y) => /\bpatri|\bsucast|\bv cene|\bk bytu/.test(y.s.f)); if (x) b.plus('estate', 537, src(x)); }
}

/** Siete: berú sa len z vety, ktorá hovorí, kde sú (na pozemku, napojené, na hranici), alebo z riadku „IS: …“. */
function media(b: Bag, all: Sentence[], land: boolean) {
  for (const s of all) {
    if (PRICE.test(s.f) || /\bnajbliz/.test(s.f)) continue;
    const near = /\bna hranic\w*|\bv (?:tesnej |bezprostrednej )?blizkosti|\bpri pozemku|\bv ulici\b/.test(s.f) && !/\b(?:lyziar|centr|skol|obchod|tur)\w*/.test(s.f);
    const listed = /^(?:\W*)(?:is|(?:inzinierske )?siete|napojenie na siete|inzinierske siete)\b/.test(s.f);
    const here = /\bna pozemku\b|\bnapojen[yaei]\w*|\bpripojen[yaei]\w*|\bpripojk\w*|\bzaveden[yaei]\w*|\bpriveden[yaei]\w*/.test(s.f) || (!land && listed);
    if (!near && !here) continue;
    // „pri alebo na pozemku“ nehovorí, kde siete naozaj sú.
    if ((near && /\bna pozemku\b/.test(s.f)) || /\bpri alebo na\b|\bna alebo pri\b/.test(s.f)) continue;
    if (UNSURE.test(near ? s.f.replace(/\bv (?:tesnej |bezprostrednej )?blizkosti/g, '') : s.f)) continue;
    const put = (key: 'water' | 'sewage', id: number, r: RegExp) => { const m = r.exec(s.f); if (m) b.plus(key, id, quote(s, m.index, m[0].length)); return Boolean(m); };
    const one = (key: 'electric' | 'gas', id: number, r: RegExp) => { const m = r.exec(s.f); if (m) b.add(key, [id], quote(s, m.index, m[0].length)); };
    const every = /\bvsetk\w+ (?:potrebn\w+ )?(?:inzinierske |ing\. ?)?(?:siet\w*|is\b)/;
    if (every.test(s.f)) { put('water', near ? 692 : 691, every); put('sewage', near ? 713 : 710, every); one('electric', near ? 699 : 698, every); one('gas', near ? 706 : 705, every); continue; }
    // Úžitková voda, filter či ohrev nie sú prípojka a voda zo studne je studňa.
    const plain = !/\buzitkov|\bfiltr|\bohrev|\btepl|\bstud(?:n|en)/.test(s.f);
    if (!put('water', near ? 695 : 693, /\bvodovod\w*|\b(?:obecn|mestsk|verejn)\w+ vod\w*/) && plain) put('water', near ? 692 : 691, /\bvod[auoy]u?\b/);
    put('water', near ? 696 : 694, /\bstud(?:n|en)\w*/);
    if (!put('sewage', near ? 713 : 710, /\bkanaliz\w*/) || !near) { put('sewage', near ? 714 : 711, /\bseptik\w*/); if (!near) put('sewage', 712, /\bzump\w*/); put('sewage', near ? 709 : 708, /\bcistick\w*|\bcov\b/); }
    if (/\b(?:380|400) ?v\b/.test(s.f)) one('electric', near ? 703 : 701, /\b(?:380|400) ?v\b/); else one('electric', near ? 699 : 698, /\belektri\w*/);
    one('gas', near ? 706 : 705, /\bplyn(?:u|om|ov\w+ pripojk\w*)?\b/);
  }
}

/** Obec a časť: zhoda musí byť v číselníku jediná. Rovnomenné obce rozlíši okres z LV alebo z textu. */
function place(src: Sources, p: Places, out: Suggestion): number | null {
  const { ad, worksheet: w, lv } = src;
  const text = `${ad.title}\n${ad.description ?? ''}`;
  const districts = [lv?.district, /\bokres(?:e|u)?\s+([\p{Lu}][\p{L} ]{2,30})/u.exec(text)?.[1]].filter(Boolean).map((x) => fold(x!.trim()));
  const towns: { town: Town; part?: { id: number; name: string }; from: string }[] = [];
  const tryName = (name: string | null | undefined, from: string, allowPart = true): boolean => {
    const n = name?.trim();
    if (!n) return false;
    let hits = p.townsNamed(n);
    if (hits.length > 1) hits = hits.filter((t) => districts.some((d) => d.startsWith(fold(t.district))));
    if (hits.length === 1) { towns.push({ town: hits[0]!, from }); return true; }
    const part = allowPart ? p.partNamed(n) : null;
    if (part) { towns.push({ town: part.town, part: part.part, from }); return true; }
    return false;
  };
  const pieces = (v: string) => v.split(/[,;/()]|\s[-–]\s/).map((x) => x.trim()).filter(Boolean);
  tryName(lv?.municipality, LV, false);
  const mesto = str(w?.mesto);
  if (mesto && !tryName(mesto, WS)) for (const x of pieces(mesto)) tryName(x, WS);
  tryName(splitFull(src.address).mesto, MANDATE);
  if (ad.locality && !tryName(ad.locality, AD)) for (const x of pieces(ad.locality)) tryName(x, AD);
  if (towns.length === 0) {
    for (const x of pieces(ad.title)) tryName(x, 'názov inzerátu');
    for (const m of text.matchAll(/\b(?:obci|obce|obec)\s+((?:\p{Lu}[\p{L}]+\s?){1,3})/gu)) {
      const words = m[1]!.trim().split(/\s+/);
      while (words.length > 0 && !tryName(words.join(' '), 'text inzerátu', false)) words.pop();
    }
  }
  const ids = new Set(towns.map((x) => x.town.id));
  if (ids.size === 0) return null;
  if (ids.size > 1) { out.notes.town_id = `Údaje sa líšia: ${[...new Map(towns.map((x) => [x.town.id, x])).values()].slice(0, 3).map((x) => `${x.town.name} (${x.from})`).join(', ')}`; return null; }
  const { town, from } = towns[0]!;
  out.data.town_id = town.id; out.from.town_id = from;
  const list = p.parts(town.id);
  const parts = new Map(towns.filter((x) => x.part).map((x) => [x.part!.id, { name: x.part!.name, from: x.from }]));
  for (const [v, f] of [[mesto, WS], [ad.locality ?? '', AD], [ad.title, 'názov inzerátu']] as const) for (const x of pieces(v)) { const hit = list.filter((y) => fold(y.name) === fold(x)); if (hit.length === 1 && fold(town.name) !== fold(x)) parts.set(hit[0]!.id, { name: x, from: f }); }
  if (parts.size === 1) { const [id, x] = [...parts][0]!; out.data.part_id = id; out.from.part_id = x.from; }

  if (p.streets(town.id).length > 0) {
    const streets = new Map<number, string>();
    for (const [v, f] of [[ad.street, AD], [str(w?.ulica), WS], [splitFull(src.address).ulica ?? null, MANDATE]] as const) { const hit = p.streetNamed(town.id, v?.split(',')[0] ?? null); if (hit && !streets.has(hit.id)) streets.set(hit.id, f); }
    if (streets.size === 0) for (const m of text.matchAll(/\b(?:ul\.|ulic[aei]|ulicu)\s+((?:[\p{L}\p{N}.]+[ ]?){1,4})/giu)) {
      const words = m[1]!.trim().replace(/\.$/, '').split(/\s+/);
      while (words.length > 0) { const hit = p.streetNamed(town.id, words.join(' ')); if (hit) { streets.set(hit.id, 'text inzerátu'); break; } words.pop(); }
    }
    if (streets.size === 1) { const [id, f] = [...streets][0]!; out.data.street_id = id; out.from.street_id = f; }
    else if (streets.size > 1) out.notes.street_id = 'Ulica v inzeráte a v pracovnom liste sa líši.';
  }
  return town.id;
}

export function suggestFrom(src: Sources, p: Places): Suggestion {
  const { ad, worksheet: w, lv, owners = [] } = src;
  const out: Suggestion = { data: {}, ad: {}, from: {}, notes: {} };
  const b = new Bag();
  if (w) fromWorksheet(b, w, ad.property_type, out.notes);
  if (owners.length > 0) {
    const kinds = new Set(owners.map((n) => { const f = fold(n); return /\bs\. ?r\. ?o\b|\ba\. ?s\.|\bspol\.|\bdruzstvo\b|\bk\. ?s\./.test(f) ? 341 : /^(?:obec|mesto)\b/.test(f) ? 343 : /slovenska republika/.test(f) ? 345 : 344; }));
    if (kinds.size === 1) b.add('ownership', [...kinds][0], LV);
  }
  if (lv && ad.property_type === 'pozemky' && !b.has('land_area_m2') && lv.parcels.length === 1 && area(lv.parcels[0]!.areaM2)) b.add('land_area_m2', lv.parcels[0]!.areaM2, LV);
  fromText(b, ad);
  const { values, from, notes } = b.finish();
  // Čo už inzerát má vyplnené, sa nenavrhuje znova.
  for (const k of AD_FILL) if (ad[k] != null) { delete values[k]; delete from[k]; delete notes[k]; delete out.notes[k]; }
  if (values.energy_class != null && !(ENERGY_CLASSES as readonly unknown[]).includes(values.energy_class)) delete values.energy_class;
  if (ad.energy_class || values.energy_class) { delete values.no_energy_cert; delete from.no_energy_cert; }
  const floor = ad.floor ?? (values.floor as number | undefined);
  if (values.position == null && !notes.position && floor != null) { values.position = floor < 0 ? 21503 : floor === 0 ? 368 : 30826; from.position = 'podľa poschodia'; }
  // Druh musí sedieť s typom inzerátu, inak by sa vo formulári nedal vybrať.
  if (values.category != null && !categoriesFor(ad.property_type).some((g) => g.items.some((x) => x.id === values.category))) { delete values.category; delete from.category; }
  for (const [k, v] of Object.entries(values)) { if ((AD_FILL as readonly string[]).includes(k)) (out.ad as Record<string, unknown>)[k] = v; else (out.data as Record<string, unknown>)[k] = v; }
  Object.assign(out.from, from); Object.assign(out.notes, notes);
  for (const k of Object.keys(out.from)) delete out.notes[k as SuggestKey];
  place(src, p, out);
  // Polia, ktoré sa druhu netýkajú, sa vo formulári neukážu, preto ich nerátame ani neposielame ďalej.
  const land = out.data.category != null && needsFor(out.data.category).includes('land');
  if (land) for (const k of ['year_built', 'year_renovated', 'building_type', 'floors', 'position', 'estate', 'heating', 'equip_type', 'state', 'house_type', 'building_area', 'no_energy_cert'] as const) { delete out.data[k]; delete out.from[k]; delete out.notes[k]; }
  return out;
}

/** Povinné polia formulára pre daný druh (podľa tabuľky portálu), ktoré inzerát ešte nemá vyplnené inde. */
export function requiredKeys(category: number | undefined, ad: Ad, hasStreets: boolean, d: NehData): SuggestKey[] {
  const out: SuggestKey[] = ['category', 'ownership', 'town_id', ...(hasStreets ? (['street_id'] as const) : [])];
  const map: Record<string, SuggestKey[]> = { usable: ['area_m2'], land: ['land_area_m2'], floor: ['floor'], state: d.state ? ['state'] : ['condition'], energy: d.no_energy_cert ? ['no_energy_cert'] : ['energy_class'],
    building_area: ['building_area'], year: ['year_built'], position: ['position'], floors: ['floors'], building_type: ['building_type'], ground: ['ground_type'], media: ['water', 'electric', 'gas', 'sewage'] };
  for (const n of category ? needsFor(category) : []) for (const k of map[n]!) if (!((AD_FILL as readonly string[]).includes(k) && ad[k as keyof AdFill] != null)) out.push(k);
  return out;
}

/**
 * Čo sa ukáže vo formulári: uložené údaje majú prednosť. Pri prvom otvorení sa doplní celý návrh, neskôr len povinné polia,
 * ktoré ešte chýbajú (čo maklér zámerne nechal prázdne, sa mu nevracia).
 */
export function mergeSuggestion(ad: Ad, saved: NehData, s: Suggestion, hasStreets: (town: number) => boolean): { data: NehData; ad: AdFill; from: Suggestion['from']; notes: Suggestion['notes']; proposed: SuggestKey[]; required: SuggestKey[] } {
  const fresh = Object.keys(saved).length === 0;
  const data: NehData = { ...saved };
  const from: Suggestion['from'] = {};
  const proposed: SuggestKey[] = [];
  const category = saved.category ?? s.data.category;
  const town = saved.town_id ?? s.data.town_id;
  const needed = new Set(requiredKeys(category, ad, town != null && hasStreets(town), { ...s.data, ...saved }));
  for (const k of Object.keys(s.data) as (keyof NehData)[]) {
    if (saved[k] !== undefined) { if (JSON.stringify(saved[k]) === JSON.stringify(s.data[k]) && s.from[k]) from[k] = s.from[k]; continue; }
    if (!fresh && !needed.has(k)) continue;
    // Ulica a časť patria k obci: k inej uloženej obci sa nenavrhujú.
    if ((k === 'street_id' || k === 'part_id') && town !== s.data.town_id) continue;
    if (k === 'no_energy_cert' && ad.energy_class) continue;
    (data as Record<string, unknown>)[k] = s.data[k]; if (s.from[k]) from[k] = s.from[k]; proposed.push(k);
  }
  for (const k of AD_FILL) if (s.ad[k] !== undefined) { if (s.from[k]) from[k] = s.from[k]; proposed.push(k); }
  const notes = Object.fromEntries(Object.entries(s.notes).filter(([k]) => (data as Record<string, unknown>)[k] === undefined));
  return { data, ad: s.ad, from, notes, proposed, required: requiredKeys(data.category, ad, town != null && hasStreets(town), data) };
}
