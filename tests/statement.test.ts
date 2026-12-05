import { describe, expect, it } from 'vitest';
import { buildStatement, inPeriod, parsePeriod, periodKey, periodLabel, shiftPeriod } from '../lib/crm/statement';
import { activeSidebarHref, sidebarFor } from '../lib/crm/nav';

describe('výpis provízií – obdobie', () => {
  const now = new Date('2026-12-05T10:00:00Z');
  it('mesiac, rok, neplatné = aktuálny mesiac', () => {
    expect(parsePeriod('2026-11', now)).toEqual({ kind: 'month', year: 2026, month: 11 });
    expect(parsePeriod('2025', now)).toEqual({ kind: 'year', year: 2025 });
    expect(parsePeriod('2026-13', now)).toEqual({ kind: 'month', year: 2026, month: 12 });
    expect(parsePeriod('x', now)).toEqual({ kind: 'month', year: 2026, month: 12 });
    expect(parsePeriod(undefined, now)).toEqual({ kind: 'month', year: 2026, month: 12 });
  });
  it('posun cez prelom roka a popis', () => {
    expect(periodKey(shiftPeriod({ kind: 'month', year: 2026, month: 1 }, -1))).toBe('2025-12');
    expect(periodKey(shiftPeriod({ kind: 'month', year: 2026, month: 12 }, 1))).toBe('2027-01');
    expect(periodKey(shiftPeriod({ kind: 'year', year: 2026 }, -1))).toBe('2025');
    expect(periodLabel({ kind: 'month', year: 2026, month: 11 })).toBe('november 2026');
  });
  it('mesiac sa počíta v slovenskom čase (polnoc 1. 12. patrí do decembra)', () => {
    expect(inPeriod('2026-11-30T23:30:00Z', { kind: 'month', year: 2026, month: 12 })).toBe(true);
    expect(inPeriod('2026-11-30T22:30:00Z', { kind: 'month', year: 2026, month: 11 })).toBe(true);
  });
});

describe('výpis provízií – súčty', () => {
  const r = (closed_at: string, gross: number, broker_amount: number, status: 'schvalena' | 'vyplatena') => ({ closed_at, gross, broker_amount, status });
  it('len obdobie, zoradené, vyplatené a na vyplatenie', () => {
    const { rows, totals } = buildStatement(
      [r('2026-11-20T10:00:00Z', 3000, 1800, 'schvalena'), r('2026-11-02T10:00:00Z', 4500.5, 2700.3, 'vyplatena'), r('2026-10-31T10:00:00Z', 1000, 600, 'vyplatena')],
      { kind: 'month', year: 2026, month: 11 },
    );
    expect(rows.map((x) => x.gross)).toEqual([4500.5, 3000]);
    expect(totals).toEqual({ count: 2, gross: 7500.5, broker: 4500.3, paid: 2700.3, unpaid: 1800 });
  });
});

describe('menu: Výpis provízií', () => {
  it('maklér a admin ho majú, Financie nie; na výpise svieti len Výpis', () => {
    for (const role of ['broker', 'admin'] as const) {
      const g = sidebarFor(role);
      expect(g.flatMap((x) => x.items).some((i) => i.href === '/crm/provizie/vypis/')).toBe(true);
      expect(activeSidebarHref('/crm/provizie/vypis/', g)).toBe('/crm/provizie/vypis/');
      expect(activeSidebarHref('/crm/provizie/', g)).toBe('/crm/provizie/');
      expect(activeSidebarHref('/crm/', g)).toBe('/crm/');
    }
    expect(sidebarFor('finance').flatMap((x) => x.items).some((i) => i.href === '/crm/provizie/vypis/')).toBe(false);
  });
});
