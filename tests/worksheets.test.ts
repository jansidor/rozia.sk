import { describe, expect, it } from 'vitest';
import { WORKSHEETS, dataGetter, fieldKeys, isWorksheetKind, parseWorksheet, progress } from '../lib/crm/worksheets';
import { PROPERTY_TYPES } from '../lib/crm/mandate';

const fd = (entries: [string, string][]) => (k: string) => entries.filter(([key]) => key === k).map(([, v]) => v);

describe('pracovné listy', () => {
  it('každý typ nového náboru má pracovný list', () => {
    for (const t of PROPERTY_TYPES) expect(isWorksheetKind(t.value)).toBe(true);
    expect(isWorksheetKind('garaz')).toBe(false);
  });
  it('kľúče polí sú v rámci listu jedinečné', () => {
    for (const ws of Object.values(WORKSHEETS)) {
      const keys = ws.sections.flatMap((s) => s.fields.map((f) => f.k));
      expect(new Set(keys).size).toBe(keys.length);
    }
  });
  it('uloží len známe polia a povolené možnosti, prázdne vynechá', () => {
    const r = parseWorksheet('byty', fd([
      ['mesto', ' Ružomberok '], ['izby', '3'], ['vytah', 'áno'], ['vytah', 'nie'], ['material', 'sklo'],
      ['kurenie', 'plyn'], ['kurenie', 'ústredné'], ['kurenie', 'atóm'], ['parkovanie__ine', 'pred domom'],
      [fieldKeys.area('exterier', 'balkon'), '4,5'], ['neznáme', 'x'], ['popis', ''],
    ]));
    expect(r).toEqual({ data: {
      mesto: 'Ružomberok', izby: '3', vytah: 'áno', kurenie: ['ústredné', 'plyn'], parkovanie__ine: 'pred domom', exterier__balkon: '4.5',
    } });
  });
  it('zlé číslo sa odmietne s názvom poľa', () => {
    expect(parseWorksheet('byty', fd([['izby', '2,5']]))).toEqual({ error: 'Zadajte číslo: Počet obytných izieb' });
    expect(parseWorksheet('domy', fd([['plocha_pozemku', 'veľa']]))).toEqual({ error: 'Zadajte číslo: Celková plocha pozemku' });
    expect(parseWorksheet('byty', fd([[fieldKeys.area('exterier', 'terasa'), '-3']]))).toHaveProperty('error');
  });
  it('príliš dlhý text sa odmietne', () => {
    expect(parseWorksheet('stavby', fd([['mesto', 'x'.repeat(201)]]))).toHaveProperty('error');
    expect(parseWorksheet('stavby', fd([['popis', 'x'.repeat(2000)]]))).toHaveProperty('data');
  });
  it('uložené dáta prejdú parserom bez zmeny (spätná kontrola)', () => {
    const first = parseWorksheet('komercnepriestory', fd([['druh', 'sklad'], ['sucast', 'kuchynka'], ['sucast', 'klimatizácia'], ['plocha', '120']]));
    if (!('data' in first)) throw new Error('parse');
    expect(parseWorksheet('komercnepriestory', dataGetter(first.data))).toEqual(first);
  });
  it('ukazovateľ vyplnenia', () => {
    const total = WORKSHEETS.pozemky.sections.flatMap((s) => s.fields).length;
    expect(progress('pozemky', null)).toEqual({ filled: 0, total });
    expect(progress('pozemky', { mesto: 'Liptovská Teplá', druh__ine: 'pasienok', siete: ['studňa'] })).toEqual({ filled: 3, total });
  });
});

import { splitAddress } from '@/lib/crm/worksheets';
describe('splitAddress', () => {
  it('rozdelí ulicu, číslo a mesto', () => {
    expect(splitAddress('Vzorová 12, Ružomberok')).toEqual({ ulica: 'Vzorová', cislo: '12', mesto: 'Ružomberok' });
    expect(splitAddress('Ul. Jána Kollára 5/A, Martin')).toEqual({ ulica: 'Ul. Jána Kollára', cislo: '5/A', mesto: 'Martin' });
  });
  it('nezrozumiteľný tvar nechá celý v ulici', () => {
    expect(splitAddress('Ružomberok, súp. č. 123, byt č. 4')).toEqual({ ulica: 'Ružomberok, súp. č. 123, byt č. 4' });
    expect(splitAddress('')).toEqual({});
  });
});
