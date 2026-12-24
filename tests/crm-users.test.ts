import { describe, expect, it } from 'vitest';
import { buildUserRows, filterUsers, parseUserFilters, userCode, userStatus, usersHref, type ProfileRaw, type StaffRaw } from '@/lib/crm/users';

const B1 = '11111111-1111-4111-8111-111111111111';
const staff = (id: string, over: Partial<StaffRaw> = {}): StaffRaw => ({
  id, full_name: `Meno ${id}`, email: `${id}@x.sk`, role: 'broker', branch_id: B1, availability: 'available', away_until: null, active: true,
  created_at: '2026-01-01T00:00:00Z', ...over,
});
const prof = (id: string, over: Partial<ProfileRaw> = {}): ProfileRaw => ({
  staff_id: id, phone: null, billing_name: null, photo_path: null, position: null, supervisor_id: null, commission_pct: null, is_manager: false, ...over,
});

describe('users', () => {
  it('kód a stav', () => {
    expect(userCode(7)).toBe('U0007');
    expect(userStatus({ active: false, availability: 'available' })).toBe('vypnuty');
    expect(userStatus({ active: true, availability: 'away' })).toBe('nepritomny');
    expect(userStatus({ active: true, availability: 'inactive' })).toBe('neaktivny');
    expect(userStatus({ active: true, availability: 'available' })).toBe('aktivny');
  });
  it('ID podľa dátumu vzniku, úroveň ručná alebo pásmo', () => {
    const rows = buildUserRows(
      [staff('b', { created_at: '2026-02-01T00:00:00Z' }), staff('a'), staff('c', { role: 'admin' })],
      [prof('b', { commission_pct: 65, position: 'Senior maklér' })],
      new Map([['a', 25000]]),
    );
    const by = Object.fromEntries(rows.map((r) => [r.id, r]));
    expect(by.a!.code).toBe('U0001');
    expect(by.b!.level).toEqual({ pct: 65, manual: true });
    expect(by.b!.position).toBe('Senior maklér');
    expect(by.a!.level).toEqual({ pct: 70, manual: false });
    expect(by.c!.level).toBeNull();
    expect(by.c!.isAdmin).toBe(true);
  });
  it('percento podľa kariérnej úrovne, aj pre admina; admin bez úrovne pomlčka', () => {
    const c = { deals: 105, level_name: 'Elite', level_min: 100, next_name: null, next_min: null, level_coef: 0.7, next_coef: null };
    const rows = buildUserRows([staff('a'), staff('c', { role: 'admin' }), staff('d', { role: 'admin' })], [], new Map(), new Map([['a', c], ['c', c], ['d', null]]));
    const by = Object.fromEntries(rows.map((r) => [r.id, r]));
    expect(by.a!.level).toEqual({ pct: 70, manual: false, name: 'Elite' });
    expect(by.c!.level).toEqual({ pct: 70, manual: false, name: 'Elite' });
    expect(by.d!.level).toBeNull();
  });
  it('filtre a parsovanie', () => {
    const rows = buildUserRows([staff('a'), staff('b', { active: false })], [prof('a', { billing_name: 'Firma s.r.o.' })], new Map());
    expect(filterUsers(rows, { pozicia: '', pobocka: '', stav: 'vypnuty', q: '' }).map((r) => r.id)).toEqual(['b']);
    expect(filterUsers(rows, { pozicia: '', pobocka: '', stav: '', q: 'firma' }).map((r) => r.id)).toEqual(['a']);
    const f = parseUserFilters({ pobocka: 'zle', stav: 'x', n: '999', p: '-1' });
    expect(f).toMatchObject({ pobocka: '', stav: '', n: 10, p: 1 });
    expect(usersHref(f, { p: 2 })).toBe('/crm/tim/?p=2');
  });
});
