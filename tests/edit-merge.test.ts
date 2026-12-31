import { describe, expect, it } from 'vitest';
import { mergeRecord } from '@/lib/crm/edit-merge';

describe('mergeRecord', () => {
  const orig = { a: 'x', b: 'y', c: ['1', '2'] };
  it('zmena druhého okna sa zachová, vlastná sa uloží', () => {
    const r = mergeRecord(orig, { ...orig, a: 'X2' }, { ...orig, b: 'Y2' });
    expect(r.conflicts).toEqual([]);
    expect(r.values).toEqual({ a: 'X2', b: 'Y2', c: ['1', '2'] });
  });
  it('rovnaká zmena nie je konflikt, rôzna je', () => {
    expect(mergeRecord(orig, { ...orig, a: 'Z' }, { ...orig, a: 'Z' }).conflicts).toEqual([]);
    expect(mergeRecord(orig, { ...orig, a: 'Z' }, { ...orig, a: 'W' }).conflicts).toEqual(['a']);
  });
  it('vymazanie poľa v tomto okne sa uplatní, ak ho druhé nemenilo', () => {
    const { b: _b, ...without } = orig;
    const r = mergeRecord(orig, orig, without as typeof orig);
    expect(r.values).toEqual(without);
  });
  it('nové pole z druhého okna sa nestratí', () => {
    const r = mergeRecord(orig, { ...orig, d: 'nové' } as typeof orig, orig);
    expect(r.values).toMatchObject({ d: 'nové' });
  });
  it('poradie vo výbere nie je zmena', () => {
    const r = mergeRecord(orig, { ...orig, a: 'Q' }, { ...orig, c: ['2', '1'] });
    expect(r.conflicts).toEqual([]);
    expect(r.values.a).toBe('Q');
  });
});
