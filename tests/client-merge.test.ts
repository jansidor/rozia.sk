import { describe, expect, it } from 'vitest';
import { mergeClientEdit, type ClientEditValues } from '@/lib/crm/client-merge';

const base: ClientEditValues = { full_name: 'Jana Nová', phone: '0900', email: 'j@x.sk', address: 'Stará 1', company_name: '', is_company: '', birth_date: '' };

describe('mergeClientEdit', () => {
  it('zmena z druhého okna sa nestratí, ak ju maklér nemenil', () => {
    const current = { ...base, address: 'Nová 2' };
    const submitted = { ...base, phone: '0911' };
    const r = mergeClientEdit(base, current, submitted);
    expect(r.conflicts).toEqual([]);
    expect(r.values.address).toBe('Nová 2');
    expect(r.values.phone).toBe('0911');
  });
  it('bez zásahu druhého okna sa uloží odoslané', () => {
    const submitted = { ...base, full_name: 'Jana Nová-Kráľová' };
    const r = mergeClientEdit(base, base, submitted);
    expect(r.conflicts).toEqual([]);
    expect(r.values).toEqual(submitted);
  });
  it('rovnaká zmena na oboch miestach nie je konflikt', () => {
    const r = mergeClientEdit(base, { ...base, phone: '0911' }, { ...base, phone: '0911 ' });
    expect(r.conflicts).toEqual([]);
    expect(r.values.phone).toBe('0911');
  });
  it('rôzna zmena toho istého poľa je konflikt', () => {
    const r = mergeClientEdit(base, { ...base, phone: '0922' }, { ...base, phone: '0911' });
    expect(r.conflicts).toEqual(['phone']);
  });
  it('medzery a prázdne hodnoty sa nepovažujú za zmenu', () => {
    const r = mergeClientEdit(base, { ...base, email: 'k@x.sk' }, { ...base, email: ' j@x.sk ' });
    expect(r.conflicts).toEqual([]);
    expect(r.values.email).toBe('k@x.sk');
  });
});
