/**
 * KPI výkonu makléra: ocenenia, nábory, obchody a provízie za zvolené obdobie.
 * Čisté funkcie nad riadkami z databázy (RLS už obmedzila, čo ktorá rola vidí), bez I/O, aby sa dali testovať.
 */
export const PERIODS = [
  { key: '30', label: '30 dní', days: 30 },
  { key: '90', label: '90 dní', days: 90 },
  { key: '365', label: '12 mesiacov', days: 365 },
] as const;
export type PeriodKey = (typeof PERIODS)[number]['key'] | 'rok';
export const DEFAULT_PERIOD: PeriodKey = '90';
const DAY = 86_400_000;

export function parsePeriod(v: unknown): PeriodKey {
  return v === '30' || v === '90' || v === '365' || v === 'rok' ? v : DEFAULT_PERIOD;
}

/** Začiatok obdobia (včítane). „rok“ = od 1. januára aktuálneho roka v Bratislave (zjednodušene podľa UTC roka dátumu). */
export function periodStart(key: PeriodKey, now: Date): Date {
  if (key === 'rok') return new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
  return new Date(now.getTime() - Number(key) * DAY);
}

export interface KpiMandate { broker_id: string; status: string; created_at: string; closed_at: string | null; valuation_id: string | null }
export interface KpiValuation { assigned_to: string | null; status: string; assigned_at: string | null }
export interface KpiCommission { broker_id: string; closed_at: string; gross: number | string; broker_amount: number | string; company_amount: number | string }

export interface Kpi {
  assignedValuations: number;
  newMandates: number;
  mandatesFromValuation: number;
  closedDeals: number;
  lostMandates: number;
  activeMandates: number;
  /** Podiel uzavretých obchodov z náborov, ktoré sa v období skončili (predaj + nedohodnutý); null, ak žiadny nie je. */
  closeRate: number | null;
  /** Priemer dní od náboru po uzavretie obchodov v období; null bez obchodu. */
  avgDaysToClose: number | null;
  /** Koľko ocenení pridelených v období skončilo náborom (približne: nábor s väzbou na ocenenie vzniknutý v období). */
  valuationToMandate: number | null;
  commissionsBooked: number;
  gross: number;
  brokerAmount: number;
  companyAmount: number;
  avgGross: number | null;
}

const inRange = (iso: string | null | undefined, from: Date, to: Date): boolean => {
  if (!iso) return false;
  const t = Date.parse(iso);
  return Number.isFinite(t) && t >= from.getTime() && t <= to.getTime();
};
const sum = (xs: readonly (number | string)[]) => xs.reduce<number>((s, x) => s + Number(x), 0);
const round2 = (n: number) => Math.round(n * 100) / 100;

export function computeKpi(
  data: { mandates: readonly KpiMandate[]; valuations: readonly KpiValuation[]; commissions: readonly KpiCommission[] },
  from: Date,
  to: Date,
): Kpi {
  const assigned = data.valuations.filter((v) => v.assigned_to && inRange(v.assigned_at, from, to)).length;
  const created = data.mandates.filter((m) => inRange(m.created_at, from, to));
  const closed = data.mandates.filter((m) => m.status === 'predany' && inRange(m.closed_at, from, to));
  const lostCount = data.mandates.filter((m) => m.status === 'nedohodnuty' && inRange(m.created_at, from, to)).length;
  const finished = closed.length + lostCount;
  const days = closed.map((m) => (Date.parse(m.closed_at!) - Date.parse(m.created_at)) / DAY).filter((d) => d >= 0);
  const fromVal = created.filter((m) => m.valuation_id).length;
  const comm = data.commissions.filter((c) => inRange(c.closed_at, from, to));
  const gross = sum(comm.map((c) => c.gross));
  return {
    assignedValuations: assigned,
    newMandates: created.length,
    mandatesFromValuation: fromVal,
    closedDeals: closed.length,
    lostMandates: lostCount,
    activeMandates: data.mandates.filter((m) => m.status === 'aktivny').length,
    closeRate: finished > 0 ? closed.length / finished : null,
    avgDaysToClose: days.length ? Math.round(sum(days) / days.length) : null,
    valuationToMandate: assigned > 0 ? Math.min(1, fromVal / assigned) : null,
    commissionsBooked: comm.length,
    gross: round2(gross),
    brokerAmount: round2(sum(comm.map((c) => c.broker_amount))),
    companyAmount: round2(sum(comm.map((c) => c.company_amount))),
    avgGross: comm.length ? round2(gross / comm.length) : null,
  };
}

/** KPI každého makléra zvlášť (pre admina), zoradené podľa hrubej provízie, potom obchodov. */
export function kpiByBroker(
  brokerIds: readonly string[],
  data: { mandates: readonly KpiMandate[]; valuations: readonly KpiValuation[]; commissions: readonly KpiCommission[] },
  from: Date,
  to: Date,
): { id: string; kpi: Kpi }[] {
  return brokerIds
    .map((id) => ({
      id,
      kpi: computeKpi({
        mandates: data.mandates.filter((m) => m.broker_id === id),
        valuations: data.valuations.filter((v) => v.assigned_to === id),
        commissions: data.commissions.filter((c) => c.broker_id === id),
      }, from, to),
    }))
    .sort((a, b) => b.kpi.gross - a.kpi.gross || b.kpi.closedDeals - a.kpi.closedDeals || b.kpi.newMandates - a.kpi.newMandates);
}

/** Posledných `n` kalendárnych mesiacov (od najstaršieho) s počtom náborov, obchodov a hrubou províziou. */
export function monthlyTrend(
  data: { mandates: readonly KpiMandate[]; commissions: readonly KpiCommission[] },
  now: Date,
  n = 6,
): { key: string; label: string; mandates: number; deals: number; gross: number }[] {
  const out: { key: string; label: string; mandates: number; deals: number; gross: number }[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1) - 1);
    const key = `${start.getUTCFullYear()}-${String(start.getUTCMonth() + 1).padStart(2, '0')}`;
    out.push({
      key,
      label: new Intl.DateTimeFormat('sk-SK', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(start),
      mandates: data.mandates.filter((m) => inRange(m.created_at, start, end)).length,
      deals: data.mandates.filter((m) => m.status === 'predany' && inRange(m.closed_at, start, end)).length,
      gross: round2(sum(data.commissions.filter((c) => inRange(c.closed_at, start, end)).map((c) => c.gross))),
    });
  }
  return out;
}

export const pct = (r: number | null): string => (r == null ? '–' : `${Math.round(r * 100)} %`);
