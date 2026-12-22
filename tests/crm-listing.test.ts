import { describe, expect, it } from 'vitest';
import { cleanSearch, countByStatus, filterHref, parseFilters } from '../lib/crm/listing';
import { SIDEBAR_SUBPAGES, isSidebarActive, navFor, sidebarFor } from '../lib/crm/nav';

describe('zoznam Nehnuteľnosti: filtre', () => {
  it('predvolene ukáže všetky a nepíše predvolené hodnoty do URL', () => {
    const f = parseFilters({});
    expect(f).toEqual({ stav: 'vsetky', q: '', mine: false, makler: '', pobocka: '', n: 10, p: 1 });
    expect(filterHref(f, {})).toBe('/crm/nabory/');
    expect(filterHref(f, { stav: 'predany', q: 'Klačno', mine: true })).toBe('/crm/nabory/?stav=predany&q=Kla%C4%8Dno&moje=1');
  });
  it('neznámy stav padne na Všetky', () => {
    expect(parseFilters({ stav: 'drop table' }).stav).toBe('vsetky');
  });
  it('hľadaný text nerozbije filter PostgREST (čiarky, zátvorky, hviezdičky)', () => {
    expect(cleanSearch('Klačno 2000/25')).toBe('Klačno 2000/25');
    expect(cleanSearch('a),status.eq.archiv,(b*')).toBe('a status.eq.archiv b');
    expect(cleanSearch('x'.repeat(100))).toHaveLength(60);
    expect(cleanSearch(undefined)).toBe('');
  });
  it('spočíta stavy', () => {
    expect(countByStatus([{ status: 'aktivny' }, { status: 'aktivny' }, { status: 'predany' }, { status: 'iny' }])).toEqual({
      vsetky: 4, aktivny: 2, predany: 1, nedohodnuty: 0, archiv: 0,
    });
  });
});

describe('bočné menu', () => {
  it('obsahuje každú skutočnú stránku roly práve raz a nič navyše', () => {
    for (const role of ['broker', 'admin', 'finance'] as const) {
      const links = sidebarFor(role).flatMap((g) => g.items).filter((i) => i.href).map((i) => i.href);
      expect(new Set(links).size).toBe(links.length);
      expect(links.filter((h) => h !== '/crm/' && !SIDEBAR_SUBPAGES.includes(h!)).sort()).toEqual(navFor(role).map((i) => i.href).sort());
    }
  });
  it('má skupiny v poradí pôvodného CRM a potom funkcie Rozie', () => {
    expect(sidebarFor('admin').map((g) => g.title)).toEqual([null, 'Dokumenty', null, 'Práca v Rozii', 'Peniaze', 'Ďalšie']);
  });
  it('Prehľad je aktívny len na úvode, Nehnuteľnosti aj na podstránkach', () => {
    expect(isSidebarActive('/crm/', '/crm/')).toBe(true);
    expect(isSidebarActive('/crm/nabory/', '/crm/')).toBe(false);
    expect(isSidebarActive('/crm/nabory/novy/', '/crm/nabory/')).toBe(true);
  });
});

describe('zoznam Nehnuteľnosti: maklér, pobočka a stránkovanie', () => {
  it('platné hodnoty idú do adresy aj exportu, neplatné sa zahodia', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    const f = parseFilters({ makler: id, pobocka: 'x', n: '25', p: '3' });
    expect(f).toMatchObject({ makler: id, pobocka: '', n: 25, p: 3 });
    expect(filterHref(f, {})).toBe(`/crm/nabory/?makler=${id}&n=25&p=3`);
    expect(filterHref(f, { p: 1, n: 10 }, '/crm/nabory/csv/')).toBe(`/crm/nabory/csv/?makler=${id}`);
    expect(parseFilters({ n: '7', p: '0' })).toMatchObject({ n: 10, p: 1 });
  });
});
