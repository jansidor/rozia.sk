import { describe, expect, it } from 'vitest';
import { dueFromDays, sanitizeVisit, VISIT_SYSTEM } from '../lib/crm/visit';

describe('záznam z obhliadky', () => {
  it('očistí zhrnutie od kontaktov a čísel, dni len 0 až 60', () => {
    const v = sanitizeVisit({ summary: 'Páčila sa kuchyňa. Volať +421 951 161 561, a@b.sk, RČ 850101/1234.', next_step: 'Poslať\nponuku', next_days: 3 });
    expect(v.summary).not.toMatch(/@|\+421|850101/);
    expect(v.next_step).toBe('Poslať ponuku');
    expect(v.next_days).toBe('3');
    expect(sanitizeVisit({ summary: 'x', next_step: '', next_days: 500 }).next_days).toBe('0');
    expect(sanitizeVisit({ summary: 'x', next_step: '', next_days: 2.5 }).next_days).toBe('0');
  });
  it('zlý vstup nič nerozbije', () => {
    expect(sanitizeVisit(null)).toEqual({ summary: '', next_step: '', next_days: '0' });
    expect(sanitizeVisit({ summary: 'x'.repeat(5000) }).summary.length).toBe(1500);
  });
  it('termín z počtu dní', () => {
    expect(dueFromDays('2026-12-22', '3')).toBe('2026-12-25');
    expect(dueFromDays('2026-12-30', '5')).toBe('2027-01-04');
    expect(dueFromDays('2026-12-22', '0')).toBe('');
  });
  it('prompt zakazuje vymýšľať a písať kontakty', () => {
    expect(VISIT_SYSTEM).toMatch(/Nič si nevymýšľaj/);
    expect(VISIT_SYSTEM).toMatch(/rodné čísla/);
  });
});
