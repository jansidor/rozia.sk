import { describe, expect, it } from 'vitest';
import { parseGoalForm, progress, quarterOf } from '../lib/crm/goals';

describe('ciele makléra', () => {
  it('štvrťrok z dátumu', () => {
    const q = quarterOf(new Date('2026-12-22T10:00:00Z'));
    expect(q.key).toBe('2026-10-01');
    expect(q.label).toBe('4. štvrťrok 2026');
    expect(q.end.toISOString()).toBe('2026-12-31T22:59:59.999Z');
    expect(quarterOf(new Date('2027-01-01T00:00:00Z')).key).toBe('2027-01-01');
    expect(quarterOf(new Date('2026-06-30T23:59:59Z')).key).toBe('2026-07-01'); // 1. 7. 01:59 v Bratislave
    expect(quarterOf(new Date('2026-06-30T21:59:59Z')).key).toBe('2026-04-01');
  });
  it('plnenie, zostatok a tempo', () => {
    const q = quarterOf(new Date('2026-12-22T10:00:00Z'));
    const now = new Date('2026-11-15T10:00:00Z');
    const half = progress(10000, 5000, q, now);
    expect(half.pct).toBe(50);
    expect(half.remaining).toBe(5000);
    expect(half.onTrack).toBe(true);
    expect(half.daysLeft).toBe(47);
    expect(progress(10000, 1000, q, now).onTrack).toBe(false);
    const done = progress(10000, 12000, q, now);
    expect(done.done).toBe(true); expect(done.pct).toBe(120); expect(done.remaining).toBe(0);
    expect(progress(10000, 0, q, new Date('2026-10-02T10:00:00Z')).onTrack).toBeNull();
  });
  it('formulár', () => {
    expect(parseGoalForm('12 000,50', '4')).toEqual({ payout: 12000.5, deals: 4 });
    expect(parseGoalForm('', '')).toEqual({ payout: null, deals: null });
    expect(parseGoalForm('abc', '')).toEqual({ error: 'Cieľ zadajte ako kladné číslo.' });
    expect(parseGoalForm('', '0')).toEqual({ error: 'Cieľ zadajte ako kladné číslo.' });
    expect(parseGoalForm('', '2.5')).toEqual({ error: 'Počet obchodov musí byť celé číslo.' });
  });
});
