import { describe, expect, it } from 'vitest';
import { birthdayHref, birthdayLabel, daysUntilBirthday, parseBirthInput } from '@/lib/crm/birthdays';

describe('narodeniny', () => {
  it('počíta dni a slovenský štítok', () => {
    expect(daysUntilBirthday('2027-01-03', '2026-12-30')).toBe(4);
    expect(daysUntilBirthday('2026-12-23', '2026-12-23')).toBe(0);
    expect([0, 1, 2, 4, 5].map(birthdayLabel)).toEqual(['dnes', 'zajtra', 'o 2 dni', 'o 4 dni', 'o 5 dní']);
  });
  it('odkaz len pri klientovi', () => {
    expect(birthdayHref({ kind: 'klient', who: 'A', on_date: '2027-01-01', entity_id: 'x' })).toBe('/crm/klienti/x/');
    expect(birthdayHref({ kind: 'kolega', who: 'B', on_date: '2027-01-01', entity_id: 'y' })).toBeNull();
  });
  it('dátum z formulára', () => {
    expect(parseBirthInput('')).toBeNull();
    expect(parseBirthInput('1980-02-29')).toBe('1980-02-29');
    expect(parseBirthInput('1981-02-29')).toBeUndefined();
    expect(parseBirthInput('5.5.1980')).toBeUndefined();
  });
});
