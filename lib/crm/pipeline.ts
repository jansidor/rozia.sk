/** Pipeline obchodov: aktívne nábory rozdelené podľa 7 krokov obchodu (mandates.deal_step, migrácia 0014). Dáta sa neukladajú, len sa zoskupujú. */
import { DEAL_STEPS } from './deal';

export interface PipelineRow {
  id: string;
  title: string;
  address: string | null;
  transaction: string;
  asking_price: number | null;
  commission_pct: number | null;
  deal_step: number;
  deal_step_at: string | null;
  updated_at: string;
  broker_id: string;
}

/** Po koľkých dňoch bez zmeny kroku sa obchod označí ako „stojí“. */
export const STALE_DAYS = 14;

const DAY = 86_400_000;

export function daysInStep(row: Pick<PipelineRow, 'deal_step_at' | 'updated_at'>, now: Date): number {
  const since = Date.parse(row.deal_step_at ?? row.updated_at);
  return Math.max(0, Math.floor((now.getTime() - since) / DAY));
}

export const isStale = (row: Pick<PipelineRow, 'deal_step_at' | 'updated_at'>, now: Date): boolean => daysInStep(row, now) >= STALE_DAYS;

/** Očakávaná provízia bez DPH (cena × %). Bez ceny alebo % je 0. Je to odhad, nie provízia z modulu Provízie. */
export const expectedCommission = (row: Pick<PipelineRow, 'asking_price' | 'commission_pct'>): number =>
  row.asking_price && row.commission_pct ? Math.round((row.asking_price * row.commission_pct) / 100) : 0;

export interface PipelineColumn { n: number; title: string; rows: PipelineRow[]; expected: number; stale: number }

export function buildPipeline(rows: PipelineRow[], now: Date): PipelineColumn[] {
  const cols: PipelineColumn[] = DEAL_STEPS.map((s) => ({ n: s.n, title: s.short, rows: [], expected: 0, stale: 0 }));
  for (const r of rows) {
    const col = cols[Math.min(Math.max(r.deal_step, 1), cols.length) - 1];
    if (!col) continue;
    col.rows.push(r);
    col.expected += expectedCommission(r);
    if (isStale(r, now)) col.stale += 1;
  }
  // v stĺpci najdlhšie stojace hore
  for (const c of cols) c.rows.sort((a, b) => daysInStep(b, now) - daysInStep(a, now));
  return cols;
}

export interface StalledDeal { id: string; title: string; days: number }

/** Obchody, ktoré stoja v jednom kroku aspoň STALE_DAYS dní; najdlhšie stojaci prvý. Na „Dnes na rade“. */
export function stalledDeals(rows: Pick<PipelineRow, 'id' | 'title' | 'deal_step_at' | 'updated_at'>[], now: Date): StalledDeal[] {
  return rows
    .map((r) => ({ id: r.id, title: r.title, days: daysInStep(r, now) }))
    .filter((r) => r.days >= STALE_DAYS)
    .sort((a, b) => b.days - a.days);
}
