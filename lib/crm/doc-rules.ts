/**
 * Povinné a odporúčané dokumenty podľa typu nehnuteľnosti a transakcie (čisté funkcie, aby sa dali testovať).
 * Zrkadlí databázovú funkciu suggest_documents (0011) a rule_matches (0005), len bez konkrétneho náboru: pravidlá fázy „nabor“,
 * spárovanie so šablónou podľa kódu alebo rodiny, pri rovnakom kóde vyhrá povinná a nižšia pozícia.
 */

export interface RuleRow { template_code: string; requirement: string; when_cond: unknown; position: number; active: boolean; stage: string }
export interface TemplateInfo { code: string; family: string | null; title: string; version: number }
export interface SuggestedDoc { code: string; requirement: 'povinna' | 'odporucana'; title: string | null; missing: boolean; pos: number }

const FROM = 'ÁÄČĎÉĚÍĹĽŇÓÔÖŔŘŠŤÚŮÜÝŽáäčďéěíĺľňóôöŕřšťúůüýž';
const TO = 'AACDEEILLNOOORRSTUUUYZaacdeeillnooorrstuuuyz';
export const normText = (t: string | null | undefined): string =>
  Array.from(t ?? '').map((c) => { const i = FROM.indexOf(c); return i >= 0 ? TO[i]! : c; }).join('').toLowerCase().replace(/[^a-z0-9]+/g, '');

const PT: Record<string, string> = { byt: 'byty', byty: 'byty', dom: 'domy', domy: 'domy', pozemok: 'pozemky', pozemky: 'pozemky', chata: 'chaty', chaty: 'chaty', apartman: 'apartmany', apartmany: 'apartmany' };
export const normPropertyType = (t: string | null | undefined): string | null => { const n = normText(t); return n === '' ? null : (PT[n] ?? n); };

/** Pravidlo zodpovedá, ak sedia všetky jeho kľúče (hodnota alebo pole hodnôt); neznámy kľúč = nezodpovedá. */
export function ruleMatches(cond: unknown, propertyType: string, transaction: string): boolean {
  const c = cond && typeof cond === 'object' && !Array.isArray(cond) ? (cond as Record<string, unknown>) : {};
  for (const [k, val] of Object.entries(c)) {
    let got: string | null;
    let norm: (v: unknown) => string | null;
    if (k === 'property_type') { got = normPropertyType(propertyType); norm = (v) => normPropertyType(String(v)); }
    else if (k === 'transaction') { got = normText(transaction); norm = (v) => normText(String(v)); }
    else return false;
    const ok = Array.isArray(val) ? val.some((v) => norm(v) === got) : norm(val) === got;
    if (!ok) return false;
  }
  return true;
}

export function suggestFor(rules: RuleRow[], templates: TemplateInfo[], propertyType: string, transaction: string): SuggestedDoc[] {
  const latest = new Map<string, TemplateInfo>();
  for (const t of templates) { const cur = latest.get(t.code); if (!cur || t.version > cur.version) latest.set(t.code, t); }
  const best = new Map<string, SuggestedDoc>();
  const add = (d: SuggestedDoc) => {
    const cur = best.get(d.code);
    const better = !cur || (d.requirement === 'povinna' && cur.requirement !== 'povinna') || (d.requirement === cur.requirement && d.pos < cur.pos);
    if (better) best.set(d.code, d);
  };
  for (const r of rules) {
    if (!r.active || r.stage !== 'nabor' || !ruleMatches(r.when_cond, propertyType, transaction)) continue;
    const requirement = r.requirement === 'povinna' ? 'povinna' : 'odporucana';
    const hits = [...latest.values()].filter((t) => t.code === r.template_code || t.family === r.template_code);
    if (hits.length === 0) add({ code: r.template_code, requirement, title: null, missing: true, pos: r.position });
    for (const t of hits) add({ code: t.code, requirement, title: t.title, missing: false, pos: r.position });
  }
  return [...best.values()].sort((a, b) => (a.requirement === 'povinna' ? 0 : 1) - (b.requirement === 'povinna' ? 0 : 1) || a.pos - b.pos || a.code.localeCompare(b.code));
}
