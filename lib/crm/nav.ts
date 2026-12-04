export type StaffRole = 'broker' | 'admin' | 'finance';

export interface NavItem { href: string; label: string }

export const ROLE_LABEL: Record<StaffRole, string> = { broker: 'Maklér', admin: 'Admin', finance: 'Financie' };

export const AVAILABILITY_LABEL: Record<string, string> = { available: 'Dostupný', away: 'Neprítomný', inactive: 'Neaktívny' };

/** Menu podľa roly. Je to len pohodlie: oprávnenia vynucuje databáza (RLS a funkcie), nie skrytý odkaz. Môj účet je v hlavičke. */
export function navFor(role: StaffRole): NavItem[] {
  switch (role) {
    case 'broker':
      return [
        { href: '/crm/ocenenia/', label: 'Moje ocenenia' },
        { href: '/crm/nepridelene/', label: 'Nepridelené' },
        { href: '/crm/nabory/', label: 'Moje nábory' },
        { href: '/crm/sablony/', label: 'Šablóny' },
      ];
    case 'admin':
      return [
        { href: '/crm/pridelenie/', label: 'Na pridelenie' },
        { href: '/crm/nabory/', label: 'Nábory' },
        { href: '/crm/financovanie/', label: 'Financovanie' },
        { href: '/crm/sablony/', label: 'Šablóny' },
        { href: '/crm/tim/', label: 'Tím' },
        { href: '/crm/nastavenia/', label: 'Nastavenia' },
      ];
    case 'finance':
      return [{ href: '/crm/financovanie/', label: 'Financovanie' }];
  }
}

export function isRole(value: unknown): value is StaffRole {
  return value === 'broker' || value === 'admin' || value === 'finance';
}

/** Aktívna položka menu: presná zhoda alebo podstránka (/crm/nabory/123/ patrí pod Nábory). */
export const isNavActive = (pathname: string, href: string): boolean => pathname === href || pathname.startsWith(href);
