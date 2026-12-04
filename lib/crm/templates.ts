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
