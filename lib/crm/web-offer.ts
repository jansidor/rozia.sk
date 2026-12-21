import type { AdData } from './ads';

/**
 * Čítanie verejnej ponuky z vlastného webu kancelárie (www.realitynb.sk) na naplnenie a dennú kontrolu Inzerátov.
 * Čisté funkcie nad HTML, sieť rieši app/crm/(app)/inzeraty/nacitat/route.ts a lib/crm/offer-sync.ts. Zmena vzhľadu webu sa prejaví ako prázdny výsledok.
 */
export const OFFER_ORIGIN = 'https://www.realitynb.sk';

export interface WebOfferItem { sourceId: string; path: string; title: string; status: 'aktivny' | 'rezervovany' | 'predany'; propertyType: string | null }
export type OfferItem = WebOfferItem & { status: 'aktivny' | 'rezervovany' };

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', bdquo: '„', ldquo: '“', rdquo: '”', sbquo: '‚', lsquo: '‘', rsquo: '’',
  bull: '•', middot: '·', euro: '€', deg: '°', sup2: '²', sup3: '³', times: '×', frac12: '½', eacute: 'é', Eacute: 'É', aacute: 'á', Aacute: 'Á', iacute: 'í', Iacute: 'Í',
  oacute: 'ó', Oacute: 'Ó', uacute: 'ú', Uacute: 'Ú', yacute: 'ý', Yacute: 'Ý', auml: 'ä', Auml: 'Ä', ocirc: 'ô', Ocirc: 'Ô', ouml: 'ö', scaron: 'š', Scaron: 'Š',
};
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z][a-z0-9]{1,9});/gi, (all, e: string) => {
    if (e[0] !== '#') return ENTITIES[e] ?? all;
    const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : '';
  });
}

/** HTML na čistý text; konce odsekov, riadkov a položiek zoznamu ostanú ako nový riadok. */
export function htmlToText(html: string): string {
  const t = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/<li\b[^>]*>/gi, '\n• ')
    .replace(/<br\s*\/?>|<\/(p|div|li|ul|ol|h[1-6])>/gi, '\n')
    .replace(/<[^>]*>/g, '');
  return decodeEntities(t).replace(/[\u00a0 \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

const line = (html: string) => htmlToText(html).replace(/\s+/g, ' ').trim();
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const cleanTitle = (t: string) => t.replace(/^\s*(rezervovan[éeáaý])\s*[:\-–]*\s*/i, '').trim().slice(0, 200) || t.slice(0, 200);

const CATEGORY: Record<string, string> = { fbyt: 'byty', fdom: 'domy', fpozemok: 'pozemky', 'fadministrativny-objekt': 'komercnepriestory' };

/** Aktívne a rezervované ponuky z úvodnej stránky. Predané sa vynechajú. */
export const parseOfferList = (html: string): OfferItem[] => parseWebOffer(html).filter((i): i is OfferItem => i.status !== 'predany');

/** Všetky ponuky z úvodnej stránky vrátane predaných. */
export function parseWebOffer(html: string): WebOfferItem[] {
  const out = new Map<string, WebOfferItem>();
  for (const block of html.split(/(?=<div class="property-block )/).slice(1)) {
    const link = /<h3>\s*<a href="(?:https:\/\/www\.realitynb\.sk)?(\/detail\/(\d{1,9})\/[a-z0-9-]*\/?)"[^>]*>([\s\S]*?)<\/a>/.exec(block);
    if (!link) continue;
    const [, path, sourceId, rawTitle] = link as unknown as [string, string, string, string];
    const title = line(rawTitle);
    const badges = [...block.matchAll(/<span class="for[^"]*">([\s\S]*?)<\/span>/g)].map((m) => line(m[1]!)).join(' ');
    const marks = plain(`${badges} ${title}`);
    const sold = /\bpredan[eay]\b/.test(marks);
    const cat = /^<div class="([^"]*)"/.exec(block)?.[1]?.split(/\s+/).find((c) => Object.hasOwn(CATEGORY, c));
    out.set(sourceId, { sourceId, path, title: cleanTitle(title), status: sold ? 'predany' : /\brezervovan/.test(marks) ? 'rezervovany' : 'aktivny', propertyType: cat ? CATEGORY[cat]! : null });
  }
  return [...out.values()];
}

/** Obce, v ktorých má kancelária ponuku (podľa filtra lokalít na webe). Hľadajú sa v názve, najdlhšie prvé; inak obec doplní maklér. */
const LOCALITIES = [
  'Biely Potok', 'Dolný Kubín', 'Habovka', 'Hubová', 'Ivachnová', 'Kalameny', 'Klokočov', 'Komjatná', 'Likavka', 'Liptovská Lúžna', 'Liptovská Štiavnica',
  'Liptovská Sielnica', 'Liptovské Sliače', 'Liptovský Hrádok', 'Liptovský Mikuláš', 'Liptovský Ondrej', 'Lisková', 'Ľubochňa', 'Ludrová', 'Martin', 'Vrútky', 'Ružomberok',
  'Štiavnička', 'Stankovany',
].sort((a, b) => b.length - a.length);
/** Skloňované tvary v názvoch ponúk („v Ružomberku“). */
const INFLECTED: [RegExp, string][] = [
  [/\bruzomberk(u|a|om)\b/, 'Ružomberok'], [/\bliptovskej luznej\b/, 'Liptovská Lúžna'], [/\bliptovskej stiavnici\b/, 'Liptovská Štiavnica'], [/\bliptovskom mikulasi\b/, 'Liptovský Mikuláš'],
  [/\bliptovskom hradku\b/, 'Liptovský Hrádok'], [/\bliptovskych sliacoch\b/, 'Liptovské Sliače'], [/\bstankovanoch\b/, 'Stankovany'], [/\bmartine\b/, 'Martin'], [/\bvrutkach\b/, 'Vrútky'],
  [/\bdolnom kubine\b/, 'Dolný Kubín'], [/\blubochni\b/, 'Ľubochňa'], [/\bliskovej\b/, 'Lisková'], [/\bhubovej\b/, 'Hubová'], [/\bkomjatnej\b/, 'Komjatná'],
];
export function guessLocality(title: string): string | null {
  const t = plain(title);
  const inflected = INFLECTED.find(([re]) => re.test(t));
  if (inflected) return inflected[1];
  return LOCALITIES.find((l) => new RegExp(`(^|[^a-z])${plain(l)}([^a-z]|$)`).test(t)) ?? null;
}

const num = (s: string): number | null => {
  const m = /\d[\d.\s]*(?:,\d+)?/.exec(s);
  if (!m) return null;
  // „1.076,50“ aj „24.23“: bodka je oddeľovač tisícov len pred trojicou číslic
  const v = Number(m[0].replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
  return Number.isFinite(v) && v > 0 ? v : null;
};

export function parseCondition(raw: string): string | null {
  const t = plain(raw);
  if (/novostavb/.test(t)) return 'novostavba';
  if (/cias/.test(t)) return 'ciastocna-rekonstrukcia';
  if (/povodn/.test(t)) return 'povodny';
  if (/komplet|po rek/.test(t)) return 'rekonstrukcia';
  return null;
}

export interface OfferDetail { data: AdData; photos: string[] }

/** Detail ponuky: názov, cena, parametre, popis a cesty k fotkám. Vráti null, ak stránka nemá očakávaný tvar. */
export function parseOfferDetail(html: string, item: Pick<OfferItem, 'sourceId' | 'propertyType'>): OfferDetail | null {
  const h1 = /class="property-title[^"]*">\s*<h1>([\s\S]*?)<\/h1>/.exec(html);
  if (!h1) return null;
  const rawTitle = line(h1[1]!);
  const type = item.propertyType;

  const priceText = line(/class="price-column[\s\S]*?<div class="price">([\s\S]*?)<\/div>/.exec(html)?.[1] ?? '');
  const p = /€/.test(priceText) ? num(priceText) : null;
  const rent = /prenajom/.test(plain(rawTitle)) && !/predaj/.test(plain(rawTitle));
  // Pri pozemkoch je na webe niekedy cena za m² („75,00 €“). Ako celková cena by zavádzala, doplní ju maklér.
  const perMetre = p != null && !rent && p < 1000;

  const about = /class="about-property">([\s\S]*?)class="lower-content"/.exec(html)?.[1] ?? '';
  const facts = [...about.matchAll(/<li><i class="la la-([a-z-]+)"><\/i>([\s\S]*?)<\/li>/g)].map((m) => ({ icon: m[1]!, text: line(m[2]!) }));
  const first = (icon: string) => facts.find((f) => f.icon === icon)?.text ?? '';
  const areas = facts.filter((f) => f.icon === 'arrows' && /\d/.test(f.text)).map((f) => num(f.text));
  let area: number | null = null;
  let land: number | null = null;
  if (type === 'pozemky') land = areas[0] ?? null;
  else if (type === 'domy' && areas.length === 1) { if ((areas[0] ?? 0) > 250) land = areas[0]!; else area = areas[0] ?? null; }
  else { area = areas[0] ?? null; land = areas[1] ?? null; }

  const roomsText = first('bed').replace(',', '.');
  const rooms = Number(/^\d{1,2}(?:\.5)?/.exec(roomsText)?.[0] ?? NaN);

  const from = html.search(/<h4>\s*Popis\s*<\/h4>/);
  const to = html.indexOf('sidebar-side', from);
  const description = from < 0 ? '' : htmlToText(html.slice(from, to < 0 ? undefined : to).replace(/^<h4>[\s\S]*?<\/h4>/, '').replace(/<div[^>]*$/, '')).slice(0, 10_000);

  const photos = [...new Set([...html.matchAll(/href="(?:https:\/\/www\.realitynb\.sk)?(\/foto\/properties\/\d+\/full\/[^"?#]+)"/g)].map((m) => decodeEntities(m[1]!)))]
    .filter((x) => x.startsWith(`/foto/properties/${item.sourceId}/full/`) && isOfferPhotoPath(x));

  return {
    data: {
      title: cleanTitle(rawTitle), description: description || null, transaction: rent ? 'prenajom' : 'predaj', property_type: type,
      locality: guessLocality(rawTitle), street: null, price: perMetre ? null : p, price_on_request: /dohod|v rk/i.test(priceText),
      area_m2: area, land_area_m2: land, rooms: Number.isFinite(rooms) && rooms > 0 ? rooms : null, floor: null,
      condition: parseCondition(first('wrench')), energy_class: null,
    },
    photos,
  };
}

/** Jediné cesty, ktoré server smie z webu kancelárie sťahovať (ochrana pred zneužitím ako proxy). */
export const isOfferPath = (v: unknown): v is string => typeof v === 'string' && /^\/detail\/\d{1,9}\/[a-z0-9-]*\/?$/.test(v);
export const isOfferPhotoPath = (v: unknown): v is string =>
  typeof v === 'string' && v.length < 400 && /^\/foto\/properties\/\d{1,9}\/full\/[^/\\?#]+\.(jpe?g|png|webp)$/i.test(v) && !v.includes('..') && !/%(2e|2f|5c|25)/i.test(v);
