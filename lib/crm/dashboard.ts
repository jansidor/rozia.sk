/** Pomocné funkcie Prehľadu podľa starého CRM (karta gratulácie, narodeniny, meniny). Čisté funkcie, aby sa dali testovať. */
import { dealsNum, type CareerStatus } from './career';

/** Prvý deň minulého mesiaca (od) a prvý deň tohto mesiaca (do, vylúčene) z dňa YYYY-MM-DD. */
export function previousMonthRange(today: string): { from: string; to: string } {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  const iso = (yy: number, mm: number) => `${yy}-${String(mm).padStart(2, '0')}-01`;
  return { from: m === 1 ? iso(y - 1, 12) : iso(y, m - 1), to: iso(y, m) };
}

const eur = new Intl.NumberFormat('sk-SK', { style: 'currency', currency: 'EUR' });
/** Suma v eurách po slovensky (0,00 €). */
export const euroText = (n: number): string => eur.format(n).replace(/\u00a0/g, ' ');

/** „Pozícia „X“ je na dosah!“ keď do ďalšej úrovne chýbajú najviac 3 obchody. */
export function nearLevelLine(s: CareerStatus | null): string | null {
  if (!s || !s.next_name || s.next_min == null) return null;
  return s.next_min - s.deals <= 3 ? `Pozícia „${s.next_name}“ je na dosah!` : null;
}

/** Veta dole v karte pozície: koľko obchodov chýba do vyššej pozície. */
export function careerFooter(s: CareerStatus | null): string | null {
  if (!s || !s.next_name || s.next_min == null) return null;
  const left = Math.max(s.next_min - s.deals, 0);
  if (left === 0) return null;
  const half = !Number.isInteger(left);
  const word = half ? 'úspešného obchodu' : left === 1 ? 'úspešný obchod' : left >= 2 && left <= 4 ? 'úspešné obchody' : 'úspešných obchodov';
  const lack = left === 1 || half ? 'chýba' : 'chýbajú';
  return `Na postup do vyššej pozície ti ${lack} ešte ${dealsNum(left)} ${word}. Držíme palce!`;
}

/** Meniny: „dnes oslavuje A, zajtra B“; chýbajúci deň sa vynechá, bez oboch nič. */
export function nameDayLine(today: string | null, tomorrow: string | null): { today: string | null; tomorrow: string | null } | null {
  return today || tomorrow ? { today, tomorrow } : null;
}
