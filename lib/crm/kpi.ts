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
import { zonedMidnight, zonedYmd } from '@/lib/crm/zone';
const DAY = 86_400_000;

export interface KpiRange {
  /** Kľúč v adrese: '30' | '90' | '365' | 'rok' | 'vlastne'. */
  key: PeriodKey | 'vlastne';
  from: Date;
  to: Date;
  /** Predošlé obdobie rovnakej dĺžky bezprostredne pred týmto. */
  prevFrom: Date;
  prevTo: Date;
  label: string;
  /** Do názvu súboru. */
  file: string;
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const MAX_RANGE_DAYS = 800;
const fmtDay = (d: Date) => new Intl.DateTimeFormat('sk-SK', { dateStyle: 'medium', timeZone: 'Europe/Bratislava' }).format(d);

/** Obdobie z adresy: ?obdobie=30|90|365|rok alebo ?od=RRRR-MM-DD&do=RRRR-MM-DD (neplatný rozsah padne na predvolené). Dni sa berú v čase Bratislavy. */
export function resolveRange(sp: { obdobie?: string | undefined; od?: string | undefined; do?: string | undefined }, now: Date): KpiRange {
  if (sp.od && sp.do && ISO_DAY.test(sp.od) && ISO_DAY.test(sp.do)) {
    const [fy, fm, fd] = sp.od.split('-').map(Number) as [number, number, number];
    const [ey, em, ed] = sp.do.split('-').map(Number) as [number, number, number];
    const from = zonedMidnight(fy, fm - 1, fd);
    const end = zonedMidnight(ey, em - 1, ed);
    if (Number.isFinite(from.getTime()) && Number.isFinite(end.getTime()) && from <= end && (end.getTime() - from.getTime()) / DAY <= MAX_RANGE_DAYS) {
      const to = new Date(zonedMidnight(ey, em - 1, ed + 1).getTime() - 1);
      const len = to.getTime() - from.getTime() + 1;
      return {
        key: 'vlastne', from, to, prevFrom: new Date(from.getTime() - len), prevTo: new Date(from.getTime() - 1),
        label: `${fmtDay(from)} až ${fmtDay(end)}`, file: `${sp.od}_${sp.do}`,
      };
    }
  }
  const key = parsePeriod(sp.obdobie);
  const from = periodStart(key, now);
  const len = now.getTime() - from.getTime();
  return {
    key, from, to: now, prevFrom: new Date(from.getTime() - len), prevTo: new Date(from.getTime() - 1),
    label: key === 'rok' ? `od 1. januára ${zonedYmd(now).y}` : `posledných ${PERIODS.find((p) => p.key === key)!.label}`,
    file: key,
  };
}

/** Zmena oproti predošlému obdobiu: { text: '+3', dir: 'up'|'down'|'same' }; null, ak nemá zmysel (obe nuly). */
export function delta(cur: number | null, prev: number | null, kind: 'count' | 'eur' | 'pct' = 'count'): { text: string; dir: 'up' | 'down' | 'same' } | null {
  if (cur == null || prev == null) return null;
  if (cur === 0 && prev === 0) return null;
  const d = cur - prev;
  if (Math.abs(d) < 1e-9) return { text: 'bez zmeny', dir: 'same' };
  const sign = d > 0 ? '+' : '−';
  const abs = Math.abs(d);
  const body = kind === 'pct' ? `${Math.round(abs * 100)} p. b.`
    : kind === 'eur' ? `${new Intl.NumberFormat('sk-SK', { maximumFractionDigits: 0 }).format(abs)} €`
    : new Intl.NumberFormat('sk-SK', { maximumFractionDigits: 1 }).format(abs);
  return { text: `${sign}${body}`, dir: d > 0 ? 'up' : 'down' };
}

export function parsePeriod(v: unknown): PeriodKey {
  return v === '30' || v === '90' || v === '365' || v === 'rok' ? v : DEFAULT_PERIOD;
}

/** Začiatok obdobia (včítane). „rok“ = od 1. januára aktuálneho roka v Bratislave. */
export function periodStart(key: PeriodKey, now: Date): Date {
  if (key === 'rok') return zonedMidnight(zonedYmd(now).y, 0, 1);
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
    const cur = zonedYmd(now);
    const start = zonedMidnight(cur.y, cur.m - i, 1);
    const sy = zonedYmd(start);
    const end = new Date(zonedMidnight(sy.y, sy.m + 1, 1).getTime() - 1);
    const key = `${sy.y}-${String(sy.m + 1).padStart(2, '0')}`;
    out.push({
      key,
      label: new Intl.DateTimeFormat('sk-SK', { month: 'long', year: 'numeric', timeZone: 'Europe/Bratislava' }).format(start),
      mandates: data.mandates.filter((m) => inRange(m.created_at, start, end)).length,
      deals: data.mandates.filter((m) => m.status === 'predany' && inRange(m.closed_at, start, end)).length,
      gross: round2(sum(data.commissions.filter((c) => inRange(c.closed_at, start, end)).map((c) => c.gross))),
    });
  }
  return out;
}

export const pct = (r: number | null): string => (r == null ? '–' : `${Math.round(r * 100)} %`);
