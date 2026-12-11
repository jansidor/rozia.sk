import { describe, expect, it } from 'vitest';
import { isNavActive, navFor, sidebarFor } from '../lib/crm/nav';

describe('menu CRM: aktívna položka', () => {
  it('zvýrazní stránku aj jej podstránky', () => {
    expect(isNavActive('/crm/nabory/', '/crm/nabory/')).toBe(true);
    expect(isNavActive('/crm/nabory/0b4c8a52-1f1e-4c1a-9a51-2f7f6a3d9e10/pracovny-list/', '/crm/nabory/')).toBe(true);
    expect(isNavActive('/crm/nabory/novy/', '/crm/nabory/')).toBe(true);
  });
  it('nezvýrazní inú sekciu ani úvod', () => {
    expect(isNavActive('/crm/', '/crm/nabory/')).toBe(false);
    expect(isNavActive('/crm/financovanie/', '/crm/nabory/')).toBe(false);
  });
  it('na každej stránke menu je aktívna najviac jedna položka', () => {
    for (const role of ['broker', 'admin', 'finance', 'lawyer'] as const) {
      const items = navFor(role);
      for (const { href } of items) expect(items.filter((i) => isNavActive(href, i.href))).toHaveLength(1);
    }
  });
});

describe('menu CRM: Dopyty z webu', () => {
  it('vidí len admin', () => {
    expect(navFor('admin').some((i) => i.href === '/crm/dopyty/')).toBe(true);
    expect(navFor('broker').some((i) => i.href === '/crm/dopyty/')).toBe(false);
    expect(navFor('finance').some((i) => i.href === '/crm/dopyty/')).toBe(false);
  });
});

describe('menu CRM: Právnik', () => {
  it('právnik vidí len žiadosti o zmluvy, notifikácie a pomoc', () => {
    expect(navFor('lawyer').map((i) => i.href)).toEqual(['/crm/pravnik/', '/crm/notifikacie/', '/crm/pomoc/']);
  });
  it('žiadosti o zmluvy nemá maklér ani financie', () => {
    expect(navFor('broker').some((i) => i.href === '/crm/pravnik/')).toBe(false);
    expect(navFor('finance').some((i) => i.href === '/crm/pravnik/')).toBe(false);
    expect(navFor('admin').some((i) => i.href === '/crm/pravnik/')).toBe(true);
  });
  it('bočné menu právnika nemá žiadnu inú položku', () => {
    const hrefs = sidebarFor('lawyer', 2).flatMap((g) => g.items.map((i) => i.href));
    expect(hrefs).toEqual(['/crm/pravnik/', '/crm/notifikacie/', '/crm/pomoc/']);
  });
});
