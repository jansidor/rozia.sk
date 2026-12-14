import { describe, expect, it } from 'vitest';
import { worksheetFacts } from '../lib/crm/worksheet-facts';

describe('údaje z pracovného listu', () => {
  it('vezme prvú neprázdnu hodnotu a očistí ju', () => {
    const f = worksheetFacts([{ data: { ulica: '  ', izby: '3' } }, { data: { ulica: 'Vzorová', cislo: '12/A', izby: '4', poschodie: 2 } }]);
    expect(f).toEqual({ street: 'Vzorová', number: '12/A', rooms: '3', floor: '2' });
  });
  it('neplatné číslo izieb alebo poschodia sa zahodí, prázdny vstup dá samé null', () => {
    expect(worksheetFacts([{ data: { izby: 'veľa', poschodie: '2. NP' } }])).toMatchObject({ rooms: null, floor: null });
    expect(worksheetFacts([])).toEqual({ street: null, number: null, rooms: null, floor: null });
    expect(worksheetFacts([{ data: 'x' }, { data: null }]).street).toBeNull();
  });
});
