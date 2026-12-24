import { describe, expect, it } from 'vitest';
import { branchAddress, branchesHref, filterBranches, parseBranchFilters, type BranchRow } from '@/lib/crm/branches';

const row = (o: Partial<BranchRow>): BranchRow => ({ id: '1', name: 'Martin', city: 'Martin', street: null, zip: '03601', phone: '095 116 1561', email: 'info@najbyvanie.sk', active: true, ...o });

describe('pobočky', () => {
  it('adresa vynechá prázdnu ulicu', () => {
    expect(branchAddress(row({}))).toBe('Martin, 03601');
    expect(branchAddress(row({ street: 'Podhora 1330/48', city: 'Ružomberok', zip: '03401' }))).toBe('Podhora 1330/48, Ružomberok, 03401');
  });
  it('filtruje podľa stavu a hľadania', () => {
    const rows = [row({}), row({ id: '2', name: 'Dolný Kubín', city: 'Dolný Kubín', zip: null, active: false })];
    expect(filterBranches(rows, parseBranchFilters({ stav: 'aktivna' })).map((b) => b.name)).toEqual(['Martin']);
    expect(filterBranches(rows, parseBranchFilters({ q: 'kubín' })).map((b) => b.name)).toEqual(['Dolný Kubín']);
    expect(filterBranches(rows, parseBranchFilters({ q: 'dolny kubin' })).map((b) => b.name)).toEqual(['Dolný Kubín']);
  });
  it('odkaz drží filter a stránku', () => {
    expect(branchesHref(parseBranchFilters({ stav: 'aktivna', q: 'mar', n: '25', p: '2' }))).toBe('/crm/pobocky/?stav=aktivna&q=mar&n=25&p=2');
    expect(branchesHref(parseBranchFilters({}))).toBe('/crm/pobocky/');
  });
});
