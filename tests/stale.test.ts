import { describe, expect, it } from 'vitest';
import { daysBetween, staleClients } from '@/lib/crm/stale';

const c = (id: string, created: string) => ({ id, full_name: `K ${id}`, created_at: created });

describe('staleClients', () => {
  it('počíta dni', () => {
    expect(daysBetween('2026-12-01T10:00:00Z', '2026-12-23')).toBe(22);
    expect(daysBetween('2026-12-30', '2026-12-23')).toBe(0);
    // 22:30 UTC je v Bratislave už 1. 12. 23:30 → nasledujúci deň: 22 dní, nie 23
    expect(daysBetween('2026-11-30T23:30:00Z', '2026-12-23')).toBe(22);
  });
  it('vyradí nových, tých s úlohou a tých s čerstvou poznámkou', () => {
    const clients = [c('a', '2026-10-01T00:00:00Z'), c('b', '2026-12-20T00:00:00Z'), c('c', '2026-10-01T00:00:00Z'), c('d', '2026-10-01T00:00:00Z')];
    const touches = [{ client_id: 'c', at: '2026-12-15T09:00:00Z' }, { client_id: null, at: '2026-12-22T00:00:00Z' }];
    const rows = staleClients(clients, touches, new Set(['d']), '2026-12-23');
    expect(rows.map((r) => r.id)).toEqual(['a']);
    expect(rows[0]!.days).toBe(83);
  });
  it('zoradí od najdlhšie bez kontaktu', () => {
    const rows = staleClients([c('x', '2026-11-01T00:00:00Z'), c('y', '2026-09-01T00:00:00Z')], [], new Set(), '2026-12-23');
    expect(rows.map((r) => r.id)).toEqual(['y', 'x']);
  });
});
