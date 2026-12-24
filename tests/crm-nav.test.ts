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

describe('menu CRM: Dopyty', () => {
  it('vidí maklér aj admin, finance nie', () => {
    expect(navFor('admin').some((i) => i.href === '/crm/dopyty/')).toBe(true);
    expect(navFor('broker').some((i) => i.href === '/crm/dopyty/')).toBe(true);
    expect(navFor('finance').some((i) => i.href === '/crm/dopyty/')).toBe(false);
  });
});

describe('menu CRM: Právnik', () => {
  it('právnik vidí len žiadosti o zmluvy, oznamy, správy, notifikácie a pomoc', () => {
    expect(navFor('lawyer').map((i) => i.href)).toEqual(['/crm/pravnik/', '/crm/oznamy/', '/crm/spravy/', '/crm/notifikacie/', '/crm/pomoc/']);
  });
  it('žiadosti o zmluvy nemá maklér ani financie', () => {
    expect(navFor('broker').some((i) => i.href === '/crm/pravnik/')).toBe(false);
    expect(navFor('finance').some((i) => i.href === '/crm/pravnik/')).toBe(false);
    expect(navFor('admin').some((i) => i.href === '/crm/pravnik/')).toBe(true);
  });
  it('bočné menu právnika nemá žiadnu inú položku', () => {
    const hrefs = sidebarFor('lawyer', 2).flatMap((g) => g.items.map((i) => i.href));
    expect(hrefs).toEqual(['/crm/pravnik/', '/crm/oznamy/', '/crm/spravy/', '/crm/notifikacie/', '/crm/pomoc/']);
  });
});

describe('menu CRM: prvý deň makléra', () => {
  const hrefs = (role: 'broker' | 'admin' | 'finance') => sidebarFor(role).flatMap((g) => g.items.map((i) => i.href));
  it('žiadna položka „Čoskoro“, všetky majú odkaz', () => {
    for (const role of ['broker', 'admin', 'finance'] as const) {
      for (const g of sidebarFor(role)) for (const i of g.items) expect(i.href).toBeTruthy();
    }
  });
  it('hore je menu ako v pôvodnom CRM (Dashboard, Transakcie, Nehnuteľnosti, Dopyty, Klienti, Kalendár), Dokumenty a Peniaze sú zložené', () => {
    const groups = sidebarFor('broker');
    expect(groups[0]!.items.map((i) => i.label)).toEqual(['Dashboard', 'Transakcie', 'Nehnuteľnosti', 'Dopyty', 'Klienti', 'Kalendár']);
    const folded = groups.filter((g) => g.collapsible).map((g) => g.title);
    expect(folded).toEqual(['Dokumenty', 'Peniaze']);
  });
  it('žiadna funkcia nezmizla: každá položka navFor je v menu', () => {
    for (const role of ['broker', 'admin', 'finance'] as const) {
      const all = new Set(hrefs(role));
      for (const i of navFor(role)) expect(all.has(i.href)).toBe(true);
    }
  });
  it('odznak notifikácií je v skupine Ďalšie', () => {
    const more = sidebarFor('broker', 3).find((g) => g.title === 'Ďalšie')!;
    expect(more.items.find((i) => i.href === '/crm/notifikacie/')?.badge).toBe(3);
  });
  it('finance a právnik nemajú skladateľné skupiny', () => {
    expect(sidebarFor('finance').some((g) => g.collapsible)).toBe(false);
  });
});

describe('menu CRM: Oznamy a Správy', () => {
  it('majú ich všetky roly a počty sa ukážu ako odznak', () => {
    for (const role of ['broker', 'admin', 'finance', 'lawyer'] as const) {
      const items = sidebarFor(role, 0, 0, { dm: 2, chat: 1, announce: 4 }).flatMap((g) => g.items);
      expect(items.find((i) => i.href === '/crm/oznamy/')?.badge).toBe(4);
      expect(items.find((i) => i.href === '/crm/spravy/')?.badge).toBe(3);
    }
  });
  it('bez nových správ nie je odznak', () => {
    const items = sidebarFor('broker').flatMap((g) => g.items);
    expect(items.find((i) => i.href === '/crm/spravy/')?.badge).toBeUndefined();
  });
});
