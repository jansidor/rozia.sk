/**
 * Číselníky lokalít Nehnutelnosti.sk (United Classifieds) → lib/crm/data/nehnutelnosti-lokality.json.
 * Spustenie: node scripts/nehnutelnosti-locations.mjs
 *
 * Zdroj je verejná dokumentácia importu (stránky City Part, County, District, Region, Street). Adresa admin.realsoft.sk/api/counter/…,
 * na ktorú odkazuje schéma, číselníky už nevracia. Ponecháva sa len Slovensko. Obsah súborov sa len číta ako text, nič sa nespúšťa.
 */
import { writeFileSync } from 'node:fs';

const BASE = 'https://plt.unitedclassifieds.sk/import/docs/v1/realsoft/';
const OUT = new URL('../lib/crm/data/nehnutelnosti-lokality.json', import.meta.url);

const text = async (path) => {
  const res = await fetch(new URL(path, BASE));
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.text();
};
/** Obsah JSON.parse('…') v súbore stránky: odstráni zápis reťazca JavaScriptu a prečíta JSON. */
const literal = (js) => {
  const from = js.indexOf('JSON.parse(') + 12;
  const to = js.lastIndexOf(`${js[from - 1]})`);
  const raw = js.slice(from, to).replace(/\\(x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|[^])/g, (_, c) =>
    c.length > 1 ? String.fromCharCode(parseInt(c.slice(1), 16)) : ({ n: '\n', t: '\t' }[c] ?? c));
  return JSON.parse(raw);
};

const html = await text('docs/import/counters/region');
const runtime = await text(html.match(/\/import\/docs\/v1\/realsoft\/(assets\/js\/runtime~main\.[0-9a-f]+\.js)/)[1]);
const cut = runtime.indexOf('||e)+"."');
const pairs = (s) => Object.fromEntries([...s.matchAll(/(\d+):"([0-9a-f]{8})"/g)].map((m) => [m[1], m[2]]));
const names = pairs(runtime.slice(0, cut));
const hashes = pairs(runtime.slice(cut));
// Stránka s tabuľkou číselníkov pozná čísla súborov (state.json, region.json, …).
let ids = null;
for (const [id, name] of Object.entries(names)) {
  const js = await text(`assets/js/${name}.${hashes[id]}.js`);
  if (!js.includes('"./region.json"')) continue;
  ids = Object.fromEntries([...js.matchAll(/"\.\/([a-z-]+)\.json":\[\d+,(\d+)\]/g)].map((m) => [m[1], m[2]]));
  break;
}
if (!ids) throw new Error('Dokumentácia zmenila štruktúru, číselníky sa nenašli.');
const load = async (name) => literal(await text(`assets/js/${ids[name]}.${hashes[ids[name]]}.js`));

const [counties, districts, regions, parts, streets] = await Promise.all(['county', 'district', 'region', 'city-part', 'street'].map(load));
const clean = (s) => String(s).replace(/[|\n;=]/g, ' ').replace(/\s+/g, ' ').trim();
const kraje = counties.filter((c) => c.state_id === '1');
const okresy = districts.filter((d) => kraje.some((k) => k.county_id === d.county_id));
const okresIds = new Set(okresy.map((d) => d.district_id));
const obce = regions.filter((r) => okresIds.has(r.district_id));
const obecIds = new Set(obce.map((r) => r.region_id));
/** Riadok na obec: „id=1:Názov;2:Názov“. */
const group = (rows, idKey) => {
  const by = new Map();
  for (const r of rows) if (obecIds.has(r.region_id)) by.set(r.region_id, [...(by.get(r.region_id) ?? []), `${r[idKey]}:${clean(r.name)}`]);
  return [...by].map(([id, list]) => `${id}=${list.join(';')}`).join('\n');
};
// Hodnoty sú texty (nie polia), aby typová kontrola a zostavenie nespracúvali desaťtisíce objektov.
writeFileSync(OUT, `${JSON.stringify({
  kraje: kraje.map((k) => `${k.county_id}|${clean(k.name)}`).join('\n'),
  okresy: okresy.map((d) => `${d.district_id}|${d.county_id}|${clean(d.name)}`).join('\n'),
  obce: obce.map((r) => `${r.region_id}|${r.district_id}|${clean(r.name)}`).join('\n'),
  casti: group(parts, 'citypart_id'),
  ulice: group(streets, 'street_id'),
}, null, 1)}\n`);
console.log(`Kraje ${kraje.length}, okresy ${okresy.length}, obce ${obce.length}.`);
