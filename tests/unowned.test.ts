import { describe, expect, it } from 'vitest';
import { countByBroker, nameKey, splitUnowned, suggestOwners } from '@/lib/crm/unowned';

describe('nábory bez majiteľa', () => {
  it('oddelí aktívne od archivovaných a predaných', () => {
    const r = splitUnowned([{ status: 'aktivny' }, { status: 'nedohodnuty' }, { status: 'predany' }]);
    expect(r.active).toHaveLength(1);
    expect(r.other).toHaveLength(2);
  });
  it('počty podľa makléra berú len aktívne', () => {
    expect(countByBroker([
      { status: 'aktivny', broker_id: 'a' }, { status: 'aktivny', broker_id: 'b' }, { status: 'aktivny', broker_id: 'b' }, { status: 'predany', broker_id: 'a' },
    ])).toEqual([{ broker_id: 'b', count: 2 }, { broker_id: 'a', count: 1 }]);
  });
  it('meno bez diakritiky a poradia', () => {
    expect(nameKey('Novák, Ján')).toBe(nameKey('jan  NOVAK'));
  });
  it('ponuka z LV len pri zhode mena, ostatných nechá na založenie', () => {
    const r = suggestOwners(['Ján Novák', 'Eva Biela', 'Ján Novák'], [{ id: '1', full_name: 'Novák Ján' }, { id: '2', full_name: 'Peter Iný' }]);
    expect(r.match).toEqual([{ id: '1', full_name: 'Novák Ján' }]);
    expect(r.unmatched).toEqual(['Eva Biela']);
  });
});
