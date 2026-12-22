import { describe, expect, it } from 'vitest';
import { computeKpi, kpiByBroker, monthlyTrend, parsePeriod, pct, periodStart } from '../lib/crm/kpi';

const now = new Date('2026-12-22T12:00:00Z');
const from = periodStart('90', now);
const m = (broker_id: string, status: string, created_at: string, closed_at: string | null = null, valuation_id: string | null = null) =>
  ({ broker_id, status, created_at, closed_at, valuation_id });

describe('KPI makléra', () => {
  it('parsePeriod padá na predvolené 90 dní', () => {
    expect(parsePeriod('30')).toBe('30');
    expect(parsePeriod('rok')).toBe('rok');
    expect(parsePeriod('x')).toBe('90');
    expect(parsePeriod(undefined)).toBe('90');
  });
  it('periodStart: 30 dní dozadu a začiatok roka', () => {
    expect(periodStart('30', now).toISOString()).toBe('2026-11-22T12:00:00.000Z');
    expect(periodStart('rok', now).toISOString()).toBe('2026-01-01T00:00:00.000Z');
  });
  it('počíta nábory, obchody, úspešnosť, dni a provízie len v období', () => {
    const data = {
      mandates: [
        m('a', 'predany', '2026-10-01T00:00:00Z', '2026-11-10T00:00:00Z', 'v1'),
        m('a', 'nedohodnuty', '2026-11-01T00:00:00Z'),
        m('a', 'aktivny', '2026-12-01T00:00:00Z', null, 'v2'),
        m('a', 'predany', '2025-01-01T00:00:00Z', '2025-03-01T00:00:00Z'),
      ],
      valuations: [
        { assigned_to: 'a', status: 'pridelene', assigned_at: '2026-11-15T00:00:00Z' },
        { assigned_to: 'a', status: 'pridelene', assigned_at: '2025-11-15T00:00:00Z' },
        { assigned_to: null, status: 'nepridelene', assigned_at: null },
      ],
      commissions: [
        { broker_id: 'a', closed_at: '2026-11-10T00:00:00Z', gross: '5000', broker_amount: '3000', company_amount: '2000' },
        { broker_id: 'a', closed_at: '2025-03-01T00:00:00Z', gross: 9000, broker_amount: 5400, company_amount: 3600 },
      ],
    };
    const k = computeKpi(data, from, now);
    expect(k.assignedValuations).toBe(1);
    expect(k.newMandates).toBe(3);
    expect(k.mandatesFromValuation).toBe(2);
    expect(k.closedDeals).toBe(1);
    expect(k.lostMandates).toBe(1);
    expect(k.activeMandates).toBe(1);
    expect(k.closeRate).toBe(0.5);
    expect(k.avgDaysToClose).toBe(40);
    expect(k.valuationToMandate).toBe(1);
    expect(k.gross).toBe(5000);
    expect(k.brokerAmount).toBe(3000);
    expect(k.companyAmount).toBe(2000);
    expect(k.avgGross).toBe(5000);
  });
  it('prázdne dáta: bez delenia nulou', () => {
    const k = computeKpi({ mandates: [], valuations: [], commissions: [] }, from, now);
    expect(k.closeRate).toBeNull();
    expect(k.avgDaysToClose).toBeNull();
    expect(k.valuationToMandate).toBeNull();
    expect(k.avgGross).toBeNull();
    expect(pct(null)).toBe('–');
    expect(pct(0.456)).toBe('46 %');
  });
  it('kpiByBroker oddelí makléra od makléra a zoradí podľa provízie', () => {
    const data = {
      mandates: [m('a', 'predany', '2026-11-01T00:00:00Z', '2026-12-01T00:00:00Z'), m('b', 'predany', '2026-11-01T00:00:00Z', '2026-12-01T00:00:00Z')],
      valuations: [],
      commissions: [
        { broker_id: 'a', closed_at: '2026-12-01T00:00:00Z', gross: 1000, broker_amount: 600, company_amount: 400 },
        { broker_id: 'b', closed_at: '2026-12-01T00:00:00Z', gross: 4000, broker_amount: 2400, company_amount: 1600 },
      ],
    };
    const r = kpiByBroker(['a', 'b'], data, from, now);
    expect(r.map((x) => x.id)).toEqual(['b', 'a']);
    expect(r[0]!.kpi.gross).toBe(4000);
  });
  it('monthlyTrend vráti 6 mesiacov od najstaršieho', () => {
    const t = monthlyTrend({
      mandates: [m('a', 'predany', '2026-12-05T00:00:00Z', '2026-12-20T00:00:00Z')],
      commissions: [{ broker_id: 'a', closed_at: '2026-12-20T00:00:00Z', gross: 700, broker_amount: 420, company_amount: 280 }],
    }, now);
    expect(t.map((x) => x.key)).toEqual(['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
    expect(t[5]).toMatchObject({ mandates: 1, deals: 1, gross: 700 });
    expect(t[0]).toMatchObject({ mandates: 0, deals: 0, gross: 0 });
  });
});
