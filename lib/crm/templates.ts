/** Knižnica šablón v CRM (čisté funkcie, aby sa dali testovať). Súbory ležia v privátnom buckete, sťahujú sa cez krátkodobý podpísaný odkaz. */

export const TEMPLATES_BUCKET = 'crm-templates';
/** Platnosť podpísaného odkazu na stiahnutie (sekundy). Odkaz sa nikde neukladá, prehliadač ho použije hneď. */
export const SIGNED_URL_TTL = 60;

/** Kód šablóny z knižnice (napr. „zmluva-o-sprostredkovani-predaja-v-priestoroch-exkluzivna“). */
export const isTemplateCode = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9](?:[a-z0-9-]{0,118}[a-z0-9])?$/.test(v);

/** Cesta v buckete musí byť tvaru templates/<kód>/v<verzia>/<súbor>.<docx|pdf> (iné cesty server nepodpíše). */
export const isTemplatePath = (v: unknown): v is string =>
  typeof v === 'string' && /^templates\/[a-z0-9-]+\/v\d+\/[a-z0-9-]+\.(docx|pdf)$/.test(v);

/** Názov stiahnutého súboru: kód a formát (bez diakritiky, bez medzier). */
export const downloadName = (code: string, format: string) => `${code}.${format === 'pdf' ? 'pdf' : 'docx'}`;

export interface TemplateRow { code: string; version: number; title: string; category: string | null; format: string }

/** Najnovšia verzia každej šablóny, zoskupené podľa kategórie (abecedne, „Ostatné“ na konci). */
export function groupLatest(rows: TemplateRow[]): { category: string; items: TemplateRow[] }[] {
  const latest = new Map<string, TemplateRow>();
  for (const r of rows) {
    const prev = latest.get(r.code);
    if (!prev || r.version > prev.version) latest.set(r.code, r);
  }
  const groups = new Map<string, TemplateRow[]>();
  for (const r of latest.values()) {
    const c = r.category?.trim() || 'Ostatné';
    groups.set(c, [...(groups.get(c) ?? []), r]);
  }
  const sk = new Intl.Collator('sk');
  return [...groups.entries()]
    .sort(([a], [b]) => (a === 'Ostatné' ? 1 : b === 'Ostatné' ? -1 : sk.compare(a, b)))
    .map(([category, items]) => ({ category, items: items.sort((x, y) => sk.compare(x.title, y.title)) }));
}

/** Zobrazené sekcie knižnice (poradie = poradie na stránke). Zaradenie je podľa kódu a názvu, takže netreba migráciu. */
export const SECTIONS = [
  'Dohody o sprostredkovaní kúpy',
  'Dohody o sprostredkovaní predaja',
  'Dohody o sprostredkovaní nájmu',
  'Rezervácie',
  'Žiadosti',
  'Kataster a vecné bremená',
  'Prihlášky a odhlášky',
  'Plnomocenstvá',
  'Protokoly a pracovné listy',
  'Nájom plus',
  'Ostatné',
] as const;
export type Section = (typeof SECTIONS)[number];

/** Text bez diakritiky a veľkých písmen, na porovnávanie a hľadanie. */
export const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[-_]+/g, ' ');

/** Do ktorej sekcie šablóna patrí; prvé pravidlo, ktoré sedí, rozhodne. */
export function sectionOf(t: Pick<TemplateRow, 'code' | 'title' | 'category'>): Section {
  const n = fold(`${t.title} ${t.code}`);
  const cat = fold(t.category ?? '');
  if (/elektronick/.test(n)) return 'Ostatné';
  const brokerage = /sprostredkovan|sprostredkovatel/.test(n);
  if (brokerage && /\bkup/.test(n)) return 'Dohody o sprostredkovaní kúpy';
  if (brokerage && /predaj/.test(n)) return 'Dohody o sprostredkovaní predaja';
  if (brokerage && /najom|najmu|prenajom|prenajm/.test(n)) return 'Dohody o sprostredkovaní nájmu';
  if (brokerage) return 'Dohody o sprostredkovaní predaja';
  if (/rezerva|trojdohoda|express/.test(n) || /rezerva/.test(cat)) return 'Rezervácie';
  if (/prihlask|odhlask/.test(n)) return 'Prihlášky a odhlášky';
  if (/vecn\w* breme|katast|\bupi\b|\bvklad|vymaz/.test(n)) return 'Kataster a vecné bremená';
  if (/ziadost|ziadanie|navrh na|urgencia|prepis|zmena odberatela|zmenu odberatela|zmenu uzivatela/.test(n)) return 'Žiadosti';
  if (/plnomocenstv/.test(n)) return 'Plnomocenstvá';
  if (/protokol|pracovny list|obhliadk|preberaci/.test(n)) return 'Protokoly a pracovné listy';
  if (/najom plus|\bn ?\+|n plus|najom|najmu|najomc|prenajim/.test(n) || /najom plus/.test(cat)) return 'Nájom plus';
  return 'Ostatné';
}

/** Najnovšie verzie, voliteľne prefiltrované hľadaným textom (všetky slová musia sedieť v názve, kóde alebo kategórii), zoradené do sekcií. */
export function groupBySection(rows: TemplateRow[], query = ''): { section: Section; items: TemplateRow[] }[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  const latest = new Map<string, TemplateRow>();
  for (const r of rows) {
    const prev = latest.get(r.code);
    if (!prev || r.version > prev.version) latest.set(r.code, r);
  }
  const sk = new Intl.Collator('sk');
  const out = new Map<Section, TemplateRow[]>();
  for (const r of latest.values()) {
    const hay = fold(`${r.title} ${r.code} ${r.category ?? ''} ${sectionOf(r)}`);
    if (!words.every((w) => hay.includes(w))) continue;
    const s = sectionOf(r);
    out.set(s, [...(out.get(s) ?? []), r]);
  }
  return SECTIONS.filter((s) => out.has(s)).map((section) => ({ section, items: out.get(section)!.sort((a, b) => sk.compare(a.title, b.title)) }));
}
