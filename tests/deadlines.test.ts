import { describe, expect, it } from 'vitest';
import { daysPhrase, daysUntil, groupDeadlines, urgencyOf, urgentCount } from '../lib/crm/deadlines';
import { buildDeadlineDigest, inDigest } from '../lib/crm/deadline-mail';

const T = '2026-12-22';
describe('naliehavosť termínov', () => {
  it('dni a skupiny', () => {
    expect(daysUntil('2026-12-25', T)).toBe(3);
    expect(urgencyOf('2026-12-21', T)).toBe('po_termine');
    expect(urgencyOf(T, T)).toBe('dnes');
    expect(urgencyOf('2026-12-25', T)).toBe('do_3_dni');
    expect(urgencyOf('2026-12-26', T)).toBe('do_7_dni');
    expect(urgencyOf('2026-12-29', T)).toBe('do_7_dni');
    expect(urgencyOf('2026-12-30', T)).toBe('neskor');
  });
  it('slovenské vyjadrenie', () => {
    expect(daysPhrase(0)).toBe('dnes');
    expect(daysPhrase(1)).toBe('zajtra');
    expect(daysPhrase(3)).toBe('o 3 dni');
    expect(daysPhrase(5)).toBe('o 5 dní');
    expect(daysPhrase(-1)).toBe('včera');
    expect(daysPhrase(-4)).toBe('pred 4 dňami');
  });
  it('zoskupenie a počet naliehavých', () => {
    const rows = [{ due_date: '2026-12-30', mandateTitle: 'B' }, { due_date: '2026-12-20', mandateTitle: 'A' }, { due_date: '2026-12-23', mandateTitle: 'C' }];
    const g = groupDeadlines(rows, T);
    expect(g.po_termine).toHaveLength(1);
    expect(g.do_3_dni).toHaveLength(1);
    expect(g.neskor).toHaveLength(1);
    expect(urgentCount(rows, T)).toBe(2);
  });
});

describe('denný e-mail s lehotami', () => {
  const item = (due: string, title = 'Byt Ružomberok') => ({ mandateId: 'm1', mandateTitle: title, kind: 'rezervacia' as const, label: null, due });
  it('do e-mailu patrí po termíne do 14 dní a najbližšie 3 dni', () => {
    expect(inDigest('2026-12-25', T)).toBe(true);
    expect(inDigest('2026-12-26', T)).toBe(false);
    expect(inDigest('2026-12-08', T)).toBe(true);
    expect(inDigest('2026-12-07', T)).toBe(false);
  });
  it('bez lehôt v rozsahu sa e-mail nevytvorí', () => {
    expect(buildDeadlineDigest([item('2027-02-01')], T, 'https://x.sk')).toBeNull();
  });
  it('obsah: predmet, odkaz na nábor, escapovanie, bez kontaktov', () => {
    const m = buildDeadlineDigest([item('2026-12-20', 'Byt <b>1</b>'), item('2026-12-24')], T, 'https://rozia.example/')!;
    expect(m.subject).toBe('Rozia: 1 lehota po termíne, 2 celkom');
    expect(m.text).toContain('https://rozia.example/crm/nabory/m1/');
    expect(m.text).toContain('Koniec rezervácie: Byt <b>1</b> (pred 2 dňami)');
    expect(m.html).toContain('Byt &lt;b&gt;1&lt;/b&gt;');
    expect(m.html).not.toContain('<b>1</b>');
    expect(m.text).not.toMatch(/@|\+421/);
  });
});
