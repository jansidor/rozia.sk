import { NAMEDAYS } from './meniny-data';
import { todayBratislava } from './tasks';

/**
 * Meniny podľa slovenského kalendára (údaje v meniny-data.ts, pozri tam zdroj a obmedzenie). Pre AI nástroj get_nameday:
 * kto má meniny v daný deň a kedy má meniny dané meno. Mená sa nikdy nedopĺňajú z pamäte modelu, len z tohto zoznamu.
 */
const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const norm = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

/** Poradie dňa v NAMEDAYS (0 = 1. 1., február má 29 dní). Neplatný dátum je null. */
const indexOf = (month: number, day: number): number | null => {
  if (!Number.isInteger(month) || !Number.isInteger(day) || month < 1 || month > 12 || day < 1 || day > (DAYS_IN_MONTH[month - 1] ?? 0)) return null;
  return DAYS_IN_MONTH.slice(0, month - 1).reduce((a, b) => a + b, 0) + day - 1;
};

const split = (s: string): string[] => s.split(',').map((x) => x.trim()).filter(Boolean);
const entry = (i: number): { main: string[]; other: string[] } => {
  const [m = '', o = ''] = (NAMEDAYS[i] ?? '').split(';');
  return { main: split(m), other: split(o) };
};

export interface NameDay { date: string; main: string[]; other: string[] }

/** Meniny v deň `iso` (RRRR-MM-DD, rok sa neberie do úvahy). */
export function namedaysOn(iso: string): NameDay | null {
  const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  const i = indexOf(Number(m[1]), Number(m[2]));
  return i === null ? null : { date: iso, ...entry(i) };
}

/** Dnešné meniny podľa slovenského času. */
export const namedaysToday = (now: Date = new Date()): NameDay | null => namedaysOn(todayBratislava(now));

/** Dni v roku, keď má meniny dané meno (bez ohľadu na diakritiku a veľkosť písmen). `main` = zvýraznené meno v kalendári. */
export function findNameday(name: string): { day: string; main: boolean }[] {
  const q = norm(name);
  if (q.length < 2) return [];
  const out: { day: string; main: boolean }[] = [];
  let i = 0;
  for (let month = 1; month <= 12; month++) {
    for (let day = 1; day <= (DAYS_IN_MONTH[month - 1] ?? 0); day++, i++) {
      const e = entry(i);
      const inMain = e.main.some((n) => norm(n) === q);
      if (inMain || e.other.some((n) => norm(n) === q)) out.push({ day: `${day}. ${month}.`, main: inMain });
    }
  }
  return out;
}

/** Krstné meno z celého mena („Ing. Radovan Vaník“ → „Radovan“): preskočí tituly s bodkou. */
export function firstNameOf(fullName: string): string {
  return fullName.split(/\s+/).find((w) => w && !w.endsWith('.') && /^\p{L}/u.test(w)) ?? '';
}
