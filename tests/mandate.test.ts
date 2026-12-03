import { describe, expect, it } from 'vitest';
import { PROPERTY_TYPES, parseNewMandate, propertyTypeLabel, transactionLabel } from '../lib/crm/mandate';
import { KNOWN } from '../lib/crm/errors';

const form = (v: Record<string, string>) => (k: string) => (v[k] ?? '').trim();

describe('nový nábor: výber typu', () => {
  it('ponúka päť typov podľa pracovných listov', () => {
    expect(PROPERTY_TYPES.map((t) => t.label)).toEqual(['Byt', 'Dom, vila, chata', 'Pozemok', 'Komerčný priestor', 'Stavba']);
  });
  it('bez typu alebo s iným typom sa nábor nevytvorí', () => {
    expect(parseNewMandate(form({ full_name: 'Ján' }))).toEqual({ error: 'Vyberte typ nehnuteľnosti' });
    expect(parseNewMandate(form({ property_type: 'garaz', full_name: 'Ján' }))).toHaveProperty('error');
  });
  it('predvolená transakcia je predaj, neznáma sa odmietne', () => {
    const ok = parseNewMandate(form({ property_type: 'domy', full_name: 'Ján Novák' }));
    expect(ok).toEqual({ input: { propertyType: 'domy', transaction: 'predaj', fullName: 'Ján Novák', phone: '', email: '', address: '' } });
    expect(parseNewMandate(form({ property_type: 'domy', transaction: 'kupa', full_name: 'Ján' }))).toEqual({ error: 'Vyberte predaj alebo prenájom' });
  });
  it('meno je povinné a e-mail musí byť platný', () => {
    expect(parseNewMandate(form({ property_type: 'byty', full_name: '' }))).toEqual({ error: 'Uveďte meno a priezvisko' });
    expect(parseNewMandate(form({ property_type: 'byty', full_name: 'Ján', email: 'zly' }))).toEqual({ error: 'Skontrolujte telefón, e-mail a adresu' });
    const ok = parseNewMandate(form({ property_type: 'pozemky', transaction: 'prenajom', full_name: 'Ján', email: 'Jan@Example.SK' }));
    expect(ok).toMatchObject({ input: { email: 'jan@example.sk', transaction: 'prenajom' } });
  });
  it('každá chyba formulára je známe hlásenie (zobrazí sa používateľovi)', () => {
    for (const v of [{} as Record<string, string>, { property_type: 'byty', transaction: 'x' }, { property_type: 'byty' }, { property_type: 'byty', full_name: 'J', email: 'x' }]) {
      const r = parseNewMandate(form(v));
      expect('error' in r && KNOWN.includes(r.error)).toBe(true);
    }
  });
  it('popisy typu a transakcie', () => {
    expect(propertyTypeLabel('byty')).toBe('Byt');
    expect(propertyTypeLabel('chaty')).toBe('chaty');
    expect(propertyTypeLabel(null)).toBe('neuvedený');
    expect(transactionLabel('prenajom')).toBe('Prenájom');
  });
});
