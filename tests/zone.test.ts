import { describe, expect, it } from 'vitest';
import { zonedMidnight, zonedYmd } from '@/lib/crm/zone';
import { quarterOf } from '@/lib/crm/goals';
import { monthlyTrend, periodStart, resolveRange } from '@/lib/crm/kpi';

describe('čas v Bratislave', () => {
  it('polnoc v zime a v lete', () => {
    expect(zonedMidnight(2027, 0, 1).toISOString()).toBe('2026-12-31T23:00:00.000Z');
    expect(zonedMidnight(2026, 6, 1).toISOString()).toBe('2026-06-30T22:00:00.000Z');
    expect(zonedMidnight(2027, 12, 1).toISOString()).toBe('2027-12-31T23:00:00.000Z');
  });
  it('okamih po polnoci miestneho času patrí už do nového roka', () => {
    const t = new Date('2026-12-31T23:30:00Z'); // 1. 1. 2027 00:30 v Bratislave
    expect(zonedYmd(t)).toEqual({ y: 2027, m: 0, d: 1 });
    expect(quarterOf(t).key).toBe('2027-01-01');
    expect(periodStart('rok', t).toISOString()).toBe('2026-12-31T23:00:00.000Z');
    expect(monthlyTrend({ mandates: [], commissions: [] }, t, 1)[0]!.key).toBe('2027-01');
  });
  it('obchod z 1. 1. 00:30 sa započíta do nového roka a štvrťroka', () => {
    const closed = '2026-12-31T23:30:00Z';
    const now = new Date('2027-02-10T10:00:00Z');
    expect(new Date(closed) >= periodStart('rok', now)).toBe(true);
    const q = quarterOf(now);
    expect(new Date(closed) >= q.start && new Date(closed) <= q.end).toBe(true);
  });
  it('vlastný rozsah dní sa berie v Bratislave', () => {
    const r = resolveRange({ od: '2026-07-01', do: '2026-07-01' }, new Date('2026-12-01T00:00:00Z'));
    expect(r.from.toISOString()).toBe('2026-06-30T22:00:00.000Z');
    expect(r.to.toISOString()).toBe('2026-07-01T21:59:59.999Z');
  });
});
