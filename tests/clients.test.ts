import { describe, expect, it } from 'vitest';
import { clientDisplayName, clientSource, clientsHref, parseClientFilters } from '../lib/crm/clients';

describe('klienti', () => {
  it('maklér má vždy pohľad „Všetci“, admin si vyberie', () => {
    expect(parseClientFilters({ zobrazenie: 'nepridelenia' }, false).view).toBe('vsetci');
    expect(parseClientFilters({ zobrazenie: 'nepridelenia' }, true).view).toBe('nepridelenia');
    expect(parseClientFilters({ zobrazenie: 'hocico' }, true).view).toBe('vsetci');
  });
  it('hľadaný text sa čistí od znakov, ktoré rozbijú filter', () => {
    expect(parseClientFilters({ q: 'Novák,(x)*"' }, true).q).toBe('Novák x');
  });
  it('odkaz nezapisuje predvolené hodnoty', () => {
    const f = parseClientFilters({}, true);
    expect(clientsHref(f, {})).toBe('/crm/klienti/');
    expect(clientsHref(f, { view: 'moji', q: 'Jana' })).toBe('/crm/klienti/?zobrazenie=moji&q=Jana');
  });
  it('zdroj a názov', () => {
    expect(clientSource('najbyvanie-import')).toBe('Import z crm2');
    expect(clientSource('neznamy')).toBe('Iný zdroj');
    expect(clientDisplayName({ full_name: 'Jana Nováková', is_company: true, company_name: 'Firma s.r.o.' })).toBe('Firma s.r.o. (Jana Nováková)');
    expect(clientDisplayName({ full_name: 'Jana Nováková', is_company: false, company_name: 'X' })).toBe('Jana Nováková');
  });

  it('stránkovanie: n a p sa overujú, predvolené sa do URL nepíšu', () => {
    const f = parseClientFilters({ n: '25', p: '3' }, true);
    expect([f.n, f.p]).toEqual([25, 3]);
    expect(parseClientFilters({ n: '7', p: '-1' }, true)).toMatchObject({ n: 10, p: 1 });
    expect(clientsHref(f, { p: 4 })).toBe('/crm/klienti/?n=25&p=4');
    expect(clientsHref(f, { n: 10, p: 1 }, '/crm/klienti/csv/')).toBe('/crm/klienti/csv/');
  });
});
