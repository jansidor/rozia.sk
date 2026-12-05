/**
 * Výpis provízií pre makléra (Financie → Výpis provízií). Len čítanie z deal_commissions (0018), nič sa neukladá.
 * Do výpisu za obdobie patria provízie podľa dátumu uzavretia obchodu (rovnaký dátum určuje aj pásmo podielu).
 * Obdobie je mesiac („2026-11“) alebo celý rok („2026“), počítané v čase Europe/Bratislava.
 */
import type { CommissionRow } from './commission';

export type Period = { kind: 'month'; year: number; month: number } | { kind: 'year'; year: number };

const TZ = 'Europe/Bratislava';
const MONTHS = ['január', 'február', 'marec', 'apríl', 'máj', 'jún', 'júl', 'august', 'september', 'október', 'november', 'december'];

/** Rok a mesiac okamihu v slovenskom čase. */
export function localYearMonth(at: Date): { year: number; month: number } {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit' }).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return { year: get('year'), month: get('month') };
}

/** Obdobie z adresy (?obdobie=2026-11 alebo 2026). Neplatné alebo chýbajúce = aktuálny mesiac. */
export function parsePeriod(raw: string | undefined, now: Date = new Date()): Period {
  const m = /^(\d{4})(?:-(\d{2}))?$/.exec(raw ?? '');
  if (m) {
    const year = Number(m[1]);
    if (year >= 2000 && year <= 2100) {
      if (m[2] === undefined) return { kind: 'year', year };
      const month = Number(m[2]);
      if (month >= 1 && month <= 12) return { kind: 'month', year, month };
    }
  }
  return { kind: 'month', ...localYearMonth(now) };
}

export const periodKey = (p: Period): string => (p.kind === 'year' ? String(p.year) : `${p.year}-${String(p.month).padStart(2, '0')}`);
export const periodLabel = (p: Period): string => (p.kind === 'year' ? `rok ${p.year}` : `${MONTHS[p.month - 1]} ${p.year}`);

/** Predchádzajúce a nasledujúce obdobie rovnakého druhu (na šípky vo výpise). */
export function shiftPeriod(p: Period, by: number): Period {
  if (p.kind === 'year') return { kind: 'year', year: p.year + by };
  const i = p.year * 12 + (p.month - 1) + by;
  return { kind: 'month', year: Math.floor(i / 12), month: (i % 12) + 1 };
}

export function inPeriod(iso: string, p: Period): boolean {
  const { year, month } = localYearMonth(new Date(iso));
  return year === p.year && (p.kind === 'year' || month === p.month);
}

export interface StatementTotals {
  count: number;
  gross: number;
  broker: number;
  paid: number;
  unpaid: number;
}

const cents = (n: number) => Math.round(n * 100) / 100;

/** Riadky výpisu (od najstaršieho) a súčty. */
export function buildStatement<T extends Pick<CommissionRow, 'closed_at' | 'gross' | 'broker_amount' | 'status'>>(
  rows: readonly T[],
  p: Period,
): { rows: T[]; totals: StatementTotals } {
  const list = rows.filter((r) => inPeriod(r.closed_at, p)).sort((a, b) => Date.parse(a.closed_at) - Date.parse(b.closed_at));
  const sum = (f: (r: T) => number) => cents(list.reduce((s, r) => s + f(r), 0));
  return {
    rows: list,
    totals: {
      count: list.length,
      gross: sum((r) => Number(r.gross)),
      broker: sum((r) => Number(r.broker_amount)),
      paid: sum((r) => (r.status === 'vyplatena' ? Number(r.broker_amount) : 0)),
      unpaid: sum((r) => (r.status === 'schvalena' ? Number(r.broker_amount) : 0)),
    },
  };
}
