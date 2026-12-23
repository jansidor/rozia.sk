/** Kariérny stav makléra (career_status, 0065). Čisté funkcie, aby sa dali testovať. */
export interface CareerStatus { deals: number; level_name: string | null; level_min: number | null; next_name: string | null; next_min: number | null }

const dealsWord = (n: number) => (n === 1 ? 'obchod' : n >= 2 && n <= 4 ? 'obchody' : 'obchodov');
const closedDeals = (n: number) => `${n} ${n === 1 ? 'uzavretý obchod' : n >= 2 && n <= 4 ? 'uzavreté obchody' : 'uzavretých obchodov'}`;

/** Veta pre Môj účet a kartu používateľa. Bez nastavených úrovní povie len počet obchodov. */
export function careerSentence(s: CareerStatus | null): string {
  if (!s) return 'Kariérny stav sa nepodarilo načítať.';
  const count = closedDeals(s.deals);
  if (!s.level_name && !s.next_name) return `${count}. Kariérne úrovne zatiaľ nie sú nastavené.`;
  const level = s.level_name ? `Úroveň ${s.level_name}` : 'Zatiaľ bez úrovne';
  const next = s.next_name && s.next_min != null ? `, do úrovne ${s.next_name} chýba ${s.next_min - s.deals} ${dealsWord(s.next_min - s.deals)}` : ', najvyššia úroveň';
  return `${level} (${count}${next}).`;
}

/** Hranica z formulára: celé číslo 0 až 100000, inak undefined. */
export function parseMinDeals(raw: string): number | undefined {
  const v = raw.trim();
  if (!/^\d{1,6}$/.test(v)) return undefined;
  const n = Number(v);
  return n <= 100000 ? n : undefined;
}
