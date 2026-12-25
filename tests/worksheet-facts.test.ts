import { describe, expect, it } from 'vitest';
import { worksheetFacts } from '../lib/crm/worksheet-facts';

const NONE = { city: null, parcel: null, lvNo: null, cadastral: null, plotArea: null, extras: null };

describe('údaje z pracovného listu', () => {
  it('byt: balkón, pivnica s výmerou a komora', () => {
    const f = worksheetFacts([{ data: { exterier__balkon: '5', exterier__pivnica: 4.5, sucast: ['internet', 'komora'] } }]);
    expect(f.extras).toBe('balkón (5 m²), pivnica (4,5 m²), komora');
    expect(worksheetFacts([{ data: {} }]).extras).toBeNull();
  });
  it('pozemok: mesto, parcela, LV, katastrálne územie a výmera', () => {
    const f = worksheetFacts([{ data: { mesto: 'Ružomberok', parcela: '501/4', lv: '2471', kat_uzemie: 'Ružomberok', vymera: '1 200,5' } }]);
    expect(f).toMatchObject({ city: 'Ružomberok', parcel: '501/4', lvNo: '2471', cadastral: 'Ružomberok', plotArea: 1200.5 });
    expect(worksheetFacts([{ data: { plocha_pozemku: 'veľký' } }]).plotArea).toBeNull();
  });
  it('vezme prvú neprázdnu hodnotu a očistí ju', () => {
    const f = worksheetFacts([{ data: { ulica: '  ', izby: '3' } }, { data: { ulica: 'Vzorová', cislo: '12/A', izby: '4', poschodie: 2 } }]);
    expect(f).toEqual({ street: 'Vzorová', number: '12/A', rooms: '3', floor: '2', area: null, ...NONE });
  });
  it('plocha z listu: čiarka aj medzery, nezmysel sa zahodí', () => {
    expect(worksheetFacts([{ data: { plocha: '58,5' } }]).area).toBe(58.5);
    expect(worksheetFacts([{ data: { plocha: 62 } }]).area).toBe(62);
    expect(worksheetFacts([{ data: { plocha: 'veľká' } }]).area).toBeNull();
  });
  it('neplatné číslo izieb alebo poschodia sa zahodí, prázdny vstup dá samé null', () => {
    expect(worksheetFacts([{ data: { izby: 'veľa', poschodie: '2. NP' } }])).toMatchObject({ rooms: null, floor: null });
    expect(worksheetFacts([])).toEqual({ street: null, number: null, rooms: null, floor: null, area: null, ...NONE });
    expect(worksheetFacts([{ data: 'x' }, { data: null }]).street).toBeNull();
  });
});
