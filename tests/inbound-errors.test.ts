import { describe, expect, it } from 'vitest';
import { countByReason, describeProblem, isProblem } from '@/lib/crm/inbound-errors';

const now = Date.parse('2026-12-25T12:00:00Z');

describe('chybné dopyty z kalkulačky', () => {
  it('chyba je problém, spracovaná udalosť nie', () => {
    expect(isProblem({ status: 'error', received_at: '2026-12-25T11:59:00Z' }, now)).toBe(true);
    expect(isProblem({ status: 'processed', received_at: '2026-12-01T00:00:00Z' }, now)).toBe(false);
  });
  it('prijatá je problém až po 15 minútach', () => {
    expect(isProblem({ status: 'received', received_at: '2026-12-25T11:50:00Z' }, now)).toBe(false);
    expect(isProblem({ status: 'received', received_at: '2026-12-25T11:40:00Z' }, now)).toBe(true);
  });
  it('popis nesie dôvod a kontakt', () => {
    const v = describeProblem({ id: '1', event_id: 'nacenime-lead-7', status: 'error', error: 'Lead nemá kontakt', received_at: 'x', payload: { meno: 'Ján', telefon: '0900 111 222', email: '' } });
    expect(v.reason).toBe('Lead nemá kontakt');
    expect(v.contact).toBe('Ján, 0900 111 222');
  });
  it('bez údajov: neznáma chyba a bez kontaktu', () => {
    const v = describeProblem({ id: '1', event_id: 'e', status: 'error', error: null, received_at: 'x', payload: null });
    expect(v.reason).toBe('Neznáma chyba');
    expect(v.contact).toBe('bez kontaktu');
  });
  it('počty podľa dôvodu od najčastejšieho', () => {
    const mk = (reason: string) => ({ id: reason, reason, receivedAt: 'x', contact: '' });
    expect(countByReason([mk('a'), mk('b'), mk('b')])).toEqual([{ reason: 'b', count: 2 }, { reason: 'a', count: 1 }]);
  });
});
