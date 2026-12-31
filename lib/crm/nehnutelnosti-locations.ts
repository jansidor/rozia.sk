import data from './data/nehnutelnosti-lokality.json';

/**
 * Číselníky lokalít Nehnutelnosti.sk (len Slovensko). Len na server: súbor má stovky kilobajtov, prehliadač dostane iba výber pre zvolenú obec.
 * Aktualizácia: node scripts/nehnutelnosti-locations.mjs
 */
export interface Town { id: number; districtId: number; countyId: number; name: string; district: string }
export interface Option { id: number; name: string }

const lines = (s: string): string[] => (s ? s.split('\n') : []);
const fold = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

let cache: { towns: Map<number, Town>; keys: { key: string; town: Town }[]; parts: Map<number, string>; streets: Map<number, string> } | null = null;
function index() {
  if (cache) return cache;
  const districts = new Map(lines(data.okresy).map((l) => { const [id, county, name] = l.split('|'); return [Number(id), { county: Number(county), name: name ?? '' }] as const; }));
  const towns = new Map<number, Town>();
  for (const l of lines(data.obce)) {
    const [id, district, name] = l.split('|');
    const d = districts.get(Number(district));
    if (d && name) towns.set(Number(id), { id: Number(id), districtId: Number(district), countyId: d.county, name, district: d.name });
  }
  const grouped = (s: string) => new Map(lines(s).map((l) => { const at = l.indexOf('='); return [Number(l.slice(0, at)), l.slice(at + 1)] as const; }));
  cache = { towns, keys: [...towns.values()].map((town) => ({ key: fold(town.name), town })), parts: grouped(data.casti), streets: grouped(data.ulice) };
  return cache;
}
const options = (s: string | undefined): Option[] =>
  (s ? s.split(';') : []).map((x) => { const at = x.indexOf(':'); return { id: Number(x.slice(0, at)), name: x.slice(at + 1) }; }).sort((a, b) => a.name.localeCompare(b.name, 'sk'));

export const townById = (id: number | null | undefined): Town | null => (id == null ? null : (index().towns.get(id) ?? null));
export const cityParts = (town: number): Option[] => options(index().parts.get(town));
export const streetsOf = (town: number): Option[] => options(index().streets.get(town));

/** Obce podľa začiatku názvu alebo slova v názve, bez ohľadu na diakritiku. Presná zhoda je prvá. */
export function searchTowns(q: string, limit = 20): Town[] {
  const f = fold(q);
  if (f.length < 2) return [];
  const rank = (key: string) => (key === f ? 0 : key.startsWith(f) ? 1 : ` ${key}`.includes(` ${f}`) ? 2 : 9);
  return index().keys.map((k) => ({ town: k.town, r: rank(k.key) })).filter((x) => x.r < 9)
    .sort((a, b) => a.r - b.r || a.town.name.localeCompare(b.town.name, 'sk')).slice(0, limit).map((x) => x.town);
}

/** Všetky obce s presne týmto názvom (bez ohľadu na diakritiku); rovnomenných je na Slovensku viac. */
export function townsNamed(name: string): Town[] {
  const f = fold(name);
  return f ? index().keys.filter((k) => k.key === f).map((k) => k.town) : [];
}

let partIndex: Map<string, { town: Town; part: Option }[]> | null = null;
/** Mestská časť podľa názvu, len ak je v celom číselníku jediná (napr. „Rybárpole“ → Ružomberok). */
export function partNamed(name: string): { town: Town; part: Option } | null {
  if (!partIndex) {
    partIndex = new Map();
    for (const town of index().towns.values()) for (const part of cityParts(town.id)) partIndex.set(fold(part.name), [...(partIndex.get(fold(part.name)) ?? []), { town, part }]);
  }
  const hits = partIndex.get(fold(name)) ?? [];
  return hits.length === 1 ? hits[0]! : null;
}

/** Ulica z interného poľa „Podhora 55“ v číselníku obce (číslo domu sa vynechá). */
export function guessStreet(town: number, street: string | null): Option | null {
  const f = fold((street ?? '').replace(/\s+\d+\s*[a-z]?(\s*\/\s*\d+\s*[a-z]?)?\s*$/i, ''));
  if (!f) return null;
  const hits = streetsOf(town).filter((s) => fold(s.name) === f);
  return hits.length === 1 ? hits[0]! : null;
}
