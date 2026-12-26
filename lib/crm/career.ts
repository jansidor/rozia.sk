/** Kariérny stav makléra (career_status, 0065). Čisté funkcie, aby sa dali testovať. */
/** deals môže byť desatinné: predaj od 4 000 € hrubej odmeny je 1, od 2 000 € 0,5, menej 0 (career_status, 0088). */
export interface CareerStatus { deals: number; level_name: string | null; level_min: number | null; next_name: string | null; next_min: number | null; level_coef?: number | null; next_coef?: number | null }

/** Počet obchodov po slovensky (polovičný predaj: 1,5). */
export const dealsNum = (n: number): string => new Intl.NumberFormat('sk-SK', { maximumFractionDigits: 1 }).format(n);
const whole = (n: number) => Number.isInteger(n);
const dealsWord = (n: number) => (!whole(n) ? 'obchodu' : n === 1 ? 'obchod' : n >= 2 && n <= 4 ? 'obchody' : 'obchodov');
const closedDeals = (n: number) => `${dealsNum(n)} ${!whole(n) ? 'uzavretého obchodu' : n === 1 ? 'uzavretý obchod' : n >= 2 && n <= 4 ? 'uzavreté obchody' : 'uzavretých obchodov'}`;

/** Veta pre Môj účet a kartu používateľa. Bez nastavených úrovní povie len počet obchodov. */
export function careerSentence(s: CareerStatus | null): string {
  if (!s) return 'Kariérny stav sa nepodarilo načítať.';
  const count = closedDeals(s.deals);
  if (!s.level_name && !s.next_name) return `${count}. Kariérne úrovne zatiaľ nie sú nastavené.`;
  const level = s.level_name ? `Úroveň ${s.level_name}` : 'Zatiaľ bez úrovne';
  const next = s.next_name && s.next_min != null ? `, do úrovne ${s.next_name} chýba ${dealsNum(s.next_min - s.deals)} ${dealsWord(s.next_min - s.deals)}` : ', najvyššia úroveň';
  return `${level} (${count}${next}).`;
}

/** Hranica z formulára: celé číslo 0 až 100000, inak undefined. */
export function parseMinDeals(raw: string): number | undefined {
  const v = raw.trim();
  if (!/^\d{1,6}$/.test(v)) return undefined;
  const n = Number(v);
  return n <= 100000 ? n : undefined;
}

/** Koeficient z formulára: prázdny = žiadny (null), číslo väčšie ako 0 a najviac 1 (čiarka aj bodka), inak undefined. */
export function parseCoefficient(raw: string): number | null | undefined {
  const v = raw.trim().replace(',', '.');
  if (!v) return null;
  if (!/^\d(\.\d{1,3})?$/.test(v)) return undefined;
  const n = Number(v);
  return n > 0 && n <= 1 ? n : undefined;
}

/** Zobrazenie koeficientu ako v starom CRM: 0.4, 0.45. */
export const coefText = (c: number | null | undefined): string => (c == null ? '–' : String(Number(c)));

/** Postup k vyššej pozícii: počet splnených obchodov, hranica a podiel pruhu 0 až 1 (od hranice aktuálnej úrovne). */
export function careerProgress(s: CareerStatus): { done: number; need: number; left: number; ratio: number } | null {
  if (s.next_min == null) return null;
  const base = s.level_min ?? 0;
  const need = Math.max(s.next_min - base, 1);
  const done = Math.min(Math.max(s.deals - base, 0), need);
  return { done, need, left: Math.max(s.next_min - s.deals, 0), ratio: done / need };
}
