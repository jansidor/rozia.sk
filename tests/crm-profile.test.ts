import { describe, expect, it } from 'vitest';
import { hierarchyDepth, parseHierarchy, parseProfile, supervisorChoices } from '../lib/crm/profile';

const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };

describe('parseProfile', () => {
  it('prijme prázdne voliteľné údaje a očistí IČO a IČ DPH', () => {
    const r = parseProfile(form({ full_name: ' Ján Vzorový ', ico: '12 345 678', ic_dph: 'sk 2020123456', past: '3' }));
    expect(r).toMatchObject({ ok: true, value: { full_name: ' Ján Vzorový'.replace('Ž', 'J') && 'Ján Vzorový', ico: '12345678', ic_dph: 'SK2020123456', past: 3 } });
  });
  it('odmietne chýbajúce meno, zlé IČO, budúci dátum a nečíselný počet', () => {
    expect(parseProfile(form({ full_name: '' }))).toMatchObject({ ok: false });
    expect(parseProfile(form({ full_name: 'A', ico: 'abc' }))).toMatchObject({ ok: false });
    expect(parseProfile(form({ full_name: 'A', birth: '2999-01-01' }))).toMatchObject({ ok: false });
    expect(parseProfile(form({ full_name: 'A', past: '-1' }))).toMatchObject({ ok: false });
    expect(parseProfile(form({ full_name: 'A', past: '2,5' }))).toMatchObject({ ok: true, value: { past: 2.5 } });
    expect(parseProfile(form({ full_name: 'A', past: '2.5' }))).toMatchObject({ ok: true, value: { past: 2.5 } });
    expect(parseProfile(form({ full_name: 'A', past: '2.3' }))).toMatchObject({ ok: false });
  });
});

describe('parseHierarchy', () => {
  it('percento s čiarkou, rozsah 1 až 70', () => {
    expect(parseHierarchy(form({ pct: '62,5' }))).toMatchObject({ ok: true, value: { pct: 62.5 } });
    expect(parseHierarchy(form({ pct: '' }))).toMatchObject({ ok: true, value: { pct: null } });
    expect(parseHierarchy(form({ pct: '71' }))).toMatchObject({ ok: false });
    expect(parseHierarchy(form({ pct: '0' }))).toMatchObject({ ok: false });
    expect(parseHierarchy(form({ pct: 'x' }))).toMatchObject({ ok: false });
  });
  it('nadriadený musí byť UUID', () => {
    expect(parseHierarchy(form({ supervisor: 'nie' }))).toMatchObject({ ok: false });
  });
});

describe('hierarchia', () => {
  const sup = new Map<string, string | null>([['a', null], ['b', 'a'], ['c', 'b'], ['d', 'a']]);
  it('ponúkne ako nadriadeného len toho, kto nie je pod používateľom', () => {
    const all = ['a', 'b', 'c', 'd'].map((id) => ({ id }));
    expect(supervisorChoices(all, sup, 'b').map((s) => s.id)).toEqual(['a', 'd']);
    expect(supervisorChoices(all, sup, 'a').map((s) => s.id)).toEqual([]);
  });
  it('hĺbka', () => {
    expect(hierarchyDepth('c', sup)).toBe(2);
    expect(hierarchyDepth('a', sup)).toBe(0);
    expect(hierarchyDepth('x', new Map([['x', 'y'], ['y', 'x']]))).toBe(50);
  });
});
