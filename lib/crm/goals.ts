/** Cieľ makléra na kalendárny štvrťrok (migrácia 0047): obdobie, plnenie a formulár. Čisté funkcie, aby sa dali testovať. */
import { zonedMidnight, zonedYmd } from '@/lib/crm/zone';
const DAY = 86_400_000;

export interface GoalRow { period_start: string; target_payout: number | string | null; target_deals: number | null }

export interface Quarter { start: Date; end: Date; key: string; label: string }

/** Štvrťrok, do ktorého patrí `now` (dni v čase Bratislavy). `end` je posledná milisekunda štvrťroka. */
export function quarterOf(now: Date): Quarter {
  const { y, m } = zonedYmd(now);
  const q = Math.floor(m / 3);
  const start = zonedMidnight(y, q * 3, 1);
  const end = new Date(zonedMidnight(y, q * 3 + 3, 1).getTime() - 1);
  return { start, end, key: `${y}-${String(q * 3 + 1).padStart(2, '0')}-01`, label: `${q + 1}. štvrťrok ${y}` };
}

export interface Progress {
  /** Splnenie v percentách (môže byť nad 100). */
  pct: number;
  remaining: number;
  done: boolean;
  /** Dní do konca štvrťroka vrátane dnešného. */
  daysLeft: number;
  /** Pri terajšom tempe cieľ vyjde; null, ak sa tempo ešte nedá posúdiť (prvé dni). */
  onTrack: boolean | null;
}

export function progress(target: number, actual: number, q: Quarter, now: Date): Progress {
  const total = Math.round((q.end.getTime() + 1 - q.start.getTime()) / DAY);
  const elapsed = Math.min(total, Math.max(1, Math.ceil((now.getTime() - q.start.getTime()) / DAY)));
  const daysLeft = Math.max(0, total - elapsed + 1);
  const pct = target > 0 ? Math.round((actual / target) * 100) : 0;
  const done = actual >= target;
  const onTrack = done ? true : elapsed < 7 ? null : actual / elapsed * total >= target;
  return { pct, remaining: Math.max(0, Math.round((target - actual) * 100) / 100), done, daysLeft, onTrack };
}

const num = (raw: string): number | null | undefined => {
  const v = raw.trim().replace(/\s/g, '').replace(',', '.');
  if (!v) return null;
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(v)) return undefined;
  const n = Number(v);
  return n > 0 ? n : undefined;
};

/** Hodnoty z formulára: výplata v eurách a počet obchodov. Prázdne obe = zrušenie cieľa. */
export function parseGoalForm(payout: string, deals: string): { payout: number | null; deals: number | null } | { error: string } {
  const p = num(payout);
  const d = num(deals);
  if (p === undefined || d === undefined) return { error: 'Cieľ zadajte ako kladné číslo.' };
  if (d !== null && !Number.isInteger(d)) return { error: 'Počet obchodov musí byť celé číslo.' };
  return { payout: p, deals: d };
}
