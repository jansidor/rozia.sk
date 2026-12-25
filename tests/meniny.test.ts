import { describe, expect, it } from 'vitest';
import { findNameday, firstNameOf, namedaysOn, namedaysToday } from '../lib/crm/meniny';
import { NAMEDAYS } from '../lib/crm/meniny-data';

describe('meniny v AI Rozia', () => {
  it('má 366 dní a každý deň okrem sviatkov aspoň jedno hlavné meno', () => {
    expect(NAMEDAYS).toHaveLength(366);
    const bez = NAMEDAYS.filter((r) => !r.split(';')[0]);
    expect(bez.length).toBeLessThanOrEqual(8);
  });
  it('známe dni sedia s kalendárom', () => {
    expect(namedaysOn('2027-01-14')?.main).toEqual(['Radovan']);
    expect(namedaysOn('2027-01-13')?.main).toEqual(['Rastislav']);
    expect(namedaysOn('2026-12-24')?.main).toEqual(['Adam', 'Eva']);
    expect(namedaysOn('2026-12-31')?.main).toEqual(['Silvester']);
    expect(namedaysOn('2028-02-29')?.main).toEqual(['Radomír']);
    expect(namedaysOn('2027-03-19')?.main).toEqual(['Jozef']);
  });
  it('neplatný dátum je null, rok sa neberie do úvahy', () => {
    expect(namedaysOn('2027-02-30')).toBeNull();
    expect(namedaysOn('2027-13-01')).toBeNull();
    expect(namedaysOn('zajtra')).toBeNull();
    expect(namedaysOn('1999-01-14')?.main).toEqual(['Radovan']);
  });
  it('dnešné meniny podľa slovenského času (polnoc v UTC je v SR už nasledujúci deň)', () => {
    expect(namedaysToday(new Date('2026-12-23T23:30:00Z'))?.main).toEqual(['Adam', 'Eva']);
    expect(namedaysToday(new Date('2026-12-23T12:00:00Z'))?.date).toBe('2026-12-23');
  });
  it('hľadanie mena bez diakritiky a veľkosti písmen', () => {
    expect(findNameday('radovan')).toContainEqual({ day: '14. 1.', main: true });
    expect(findNameday('RADOMIR').some((d) => d.day === '29. 2.')).toBe(true);
    expect(findNameday('Xyzzy')).toEqual([]);
    expect(findNameday('a')).toEqual([]);
  });
  it('krstné meno z účtu', () => {
    expect(firstNameOf('Radovan Vaník')).toBe('Radovan');
    expect(firstNameOf('Ing. Ján Černák')).toBe('Ján');
    expect(firstNameOf('')).toBe('');
  });
});
