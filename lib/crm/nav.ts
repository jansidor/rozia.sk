export type StaffRole = 'broker' | 'admin' | 'finance' | 'lawyer';

export interface NavItem { href: string; label: string }

export const ROLE_LABEL: Record<StaffRole, string> = { broker: 'Maklér', admin: 'Admin', finance: 'Financie', lawyer: 'Právnik' };

export const AVAILABILITY_LABEL: Record<string, string> = { available: 'Dostupný', away: 'Neprítomný', inactive: 'Neaktívny' };

/** Menu podľa roly. Je to len pohodlie: oprávnenia vynucuje databáza (RLS a funkcie), nie skrytý odkaz. Môj účet je v hlavičke. */
export function navFor(role: StaffRole): NavItem[] {
  switch (role) {
    case 'broker':
      return [
        { href: '/crm/ocenenia/', label: 'Moje ocenenia' },
        { href: '/crm/nepridelene/', label: 'Nepridelené' },
        { href: '/crm/nabory/', label: 'Moje nábory' },
        { href: '/crm/pipeline/', label: 'Pipeline obchodov' },
        { href: '/crm/ulohy/', label: 'Úlohy' },
        { href: '/crm/terminy/', label: 'Termíny a lehoty' },
        { href: '/crm/kalendar/', label: 'Kalendár' },
        { href: '/crm/inzeraty/', label: 'Inzeráty' },
        { href: '/crm/klienti/', label: 'Klienti' },
        { href: '/crm/vykon/', label: 'Výkon' },
        { href: '/crm/provizie/', label: 'Provízie' },
        { href: '/crm/faktury/', label: 'Faktúry' },
        { href: '/crm/dobropisy/', label: 'Dobropisy' },
        { href: '/crm/dennik/', label: 'Denník pohybov' },
        { href: '/crm/aml/', label: 'AML / KYC' },
        { href: '/crm/doklady/', label: 'Kontrola dokladov' },
        { href: '/crm/sablony/', label: 'Šablóny' },
        { href: '/crm/notifikacie/', label: 'Notifikácie' },
        { href: '/crm/pomoc/', label: 'Pomoc' },
      ];
    case 'admin':
      return [
        { href: '/crm/pridelenie/', label: 'Na pridelenie' },
        { href: '/crm/dopyty/', label: 'Dopyty z webu' },
        { href: '/crm/nabory/', label: 'Nábory' },
        { href: '/crm/pipeline/', label: 'Pipeline obchodov' },
        { href: '/crm/ulohy/', label: 'Úlohy' },
        { href: '/crm/terminy/', label: 'Termíny a lehoty' },
        { href: '/crm/kalendar/', label: 'Kalendár' },
        { href: '/crm/inzeraty/', label: 'Inzeráty' },
        { href: '/crm/klienti/', label: 'Klienti' },
        { href: '/crm/financovanie/', label: 'Financovanie' },
        { href: '/crm/vykon/', label: 'Výkon' },
        { href: '/crm/provizie/', label: 'Provízie' },
        { href: '/crm/faktury/', label: 'Faktúry' },
        { href: '/crm/dobropisy/', label: 'Dobropisy' },
        { href: '/crm/dennik/', label: 'Denník pohybov' },
        { href: '/crm/aml/', label: 'AML / KYC' },
        { href: '/crm/doklady/', label: 'Kontrola dokladov' },
        { href: '/crm/pravnik/', label: 'Žiadosti o zmluvy' },
        { href: '/crm/sablony/', label: 'Šablóny' },
        { href: '/crm/tim/', label: 'Tím' },
        { href: '/crm/nastavenia/', label: 'Nastavenia' },
        { href: '/crm/notifikacie/', label: 'Notifikácie' },
        { href: '/crm/pomoc/', label: 'Pomoc' },
      ];
    case 'finance':
      return [
        { href: '/crm/financovanie/', label: 'Financovanie' },
        { href: '/crm/faktury/', label: 'Faktúry' },
        { href: '/crm/dobropisy/', label: 'Dobropisy' },
        { href: '/crm/notifikacie/', label: 'Notifikácie' },
        { href: '/crm/pomoc/', label: 'Pomoc' },
      ];
    case 'lawyer':
      return [
        { href: '/crm/pravnik/', label: 'Žiadosti o zmluvy' },
        { href: '/crm/notifikacie/', label: 'Notifikácie' },
        { href: '/crm/pomoc/', label: 'Pomoc' },
      ];
  }
}

export function isRole(value: unknown): value is StaffRole {
  return value === 'broker' || value === 'admin' || value === 'finance' || value === 'lawyer';
}

/** Aktívna položka menu: presná zhoda alebo podstránka (/crm/nabory/123/ patrí pod Nábory). */
export const isNavActive = (pathname: string, href: string): boolean => pathname === href || pathname.startsWith(href);

/**
 * Bočné menu v skupinách podľa návrhu ROZIA (Hlavná, Tím a financie, Compliance a administrácia).
 * Položka bez `href` je modul, ktorý ešte neexistuje: ukáže sa sivo s nápisom „Čoskoro“ a nedá sa na ňu kliknúť.
 * `icon` je názov ikony z lucide-react (mapuje ho components/crm-sidebar.tsx).
 */
export type NavIcon =
  | 'kpi' | 'academy' | 'overview' | 'pipeline' | 'valuation' | 'unassigned' | 'property' | 'listing' | 'clients' | 'contracts' | 'tasks' | 'calendar' | 'deadlines'
  | 'team' | 'financing' | 'commission' | 'statement' | 'revenue' | 'ledger' | 'invoice' | 'credit'
  | 'aml' | 'docs-check' | 'bell' | 'settings' | 'help' | 'web-leads' | 'legal';

export interface SidebarItem { label: string; icon: NavIcon; href?: string; badge?: number }
export interface SidebarGroup { title: string | null; items: SidebarItem[] }

const soon = (label: string, icon: NavIcon): SidebarItem => ({ label, icon });

export function sidebarFor(role: StaffRole, unread = 0, urgentDeadlines = 0): SidebarGroup[] {
  const real = new Map(navFor(role).map((i) => [i.href, i.label]));
  const link = (href: string, icon: NavIcon): SidebarItem[] => (real.has(href) ? [{ href, label: real.get(href)!, icon }] : []);

  const main: SidebarItem[] = [
    soon('Akadémia', 'academy'),
    { href: '/crm/', label: 'Prehľad', icon: 'overview' },
    ...(real.has('/crm/pipeline/') ? link('/crm/pipeline/', 'pipeline') : [soon('Pipeline obchodov', 'pipeline')]),
    ...link('/crm/pridelenie/', 'unassigned'),
    ...link('/crm/dopyty/', 'web-leads'),
    ...link('/crm/ocenenia/', 'valuation'),
    ...link('/crm/nepridelene/', 'unassigned'),
    ...(real.has('/crm/nabory/') ? [{ href: '/crm/nabory/', label: 'Nehnuteľnosti', icon: 'property' as const }] : []),
    ...(real.has('/crm/inzeraty/') ? link('/crm/inzeraty/', 'listing') : [soon('Inzeráty', 'listing')]),
    ...(real.has('/crm/klienti/') ? link('/crm/klienti/', 'clients') : [soon('Klienti', 'clients')]),
    ...(real.has('/crm/sablony/') ? [{ href: '/crm/sablony/', label: 'Zmluvy a šablóny', icon: 'contracts' as const }] : []),
    ...(real.has('/crm/ulohy/') ? link('/crm/ulohy/', 'tasks') : [soon('Úlohy', 'tasks')]),
    ...link('/crm/terminy/', 'deadlines').map((i) => (urgentDeadlines > 0 ? { ...i, badge: urgentDeadlines } : i)),
    ...link('/crm/kalendar/', 'calendar'),
  ];
  const money: SidebarItem[] = [
    ...link('/crm/tim/', 'team'),
    ...link('/crm/financovanie/', 'financing'),
    ...link('/crm/vykon/', 'kpi'),
    ...link('/crm/provizie/', 'commission'),
    real.has('/crm/provizie/') ? { href: '/crm/provizie/vypis/', label: 'Výpis provízií', icon: 'statement' } : soon('Výpis provízií', 'statement'),
    soon('Revenue Share', 'revenue'),
    ...(real.has('/crm/dennik/') ? link('/crm/dennik/', 'ledger') : [soon('Denník pohybov', 'ledger')]),
    ...(real.has('/crm/faktury/') ? link('/crm/faktury/', 'invoice') : [soon('Faktúry', 'invoice')]),
    ...(real.has('/crm/dobropisy/') ? link('/crm/dobropisy/', 'credit') : [soon('Dobropisy', 'credit')]),
  ];
  if (role === 'lawyer') {
    return [
      { title: null, items: [...link('/crm/pravnik/', 'legal'), ...link('/crm/notifikacie/', 'bell').map((i) => (unread > 0 ? { ...i, badge: unread } : i)), ...link('/crm/pomoc/', 'help')] },
    ];
  }
  const compliance: SidebarItem[] = [
    ...(real.has('/crm/aml/') ? link('/crm/aml/', 'aml') : [soon('AML / KYC', 'aml')]),
    ...(real.has('/crm/doklady/') ? link('/crm/doklady/', 'docs-check') : [soon('Kontrola dokladov', 'docs-check')]),
    ...link('/crm/pravnik/', 'legal'),
    ...(real.has('/crm/notifikacie/') ? [{ href: '/crm/notifikacie/', label: real.get('/crm/notifikacie/')!, icon: 'bell' as const, ...(unread > 0 ? { badge: unread } : {}) }] : [soon('Notifikácie', 'bell')]),
    ...link('/crm/nastavenia/', 'settings'),
    ...link('/crm/pomoc/', 'help'),
  ];
  return [
    { title: null, items: main },
    { title: 'Tím a financie', items: money },
    { title: 'Compliance a administrácia', items: compliance },
  ];
}

/** Podstránky, ktoré majú v bočnom menu vlastnú položku (navFor ich nemá, patria pod nadradenú stránku). */
export const SIDEBAR_SUBPAGES = ['/crm/provizie/vypis/'];

/** Zodpovedá položka bočného menu adrese? Prehľad (/crm/) len na úvodnej stránke. */
export const isSidebarActive = (pathname: string, href: string): boolean =>
  href === '/crm/' ? pathname === '/crm/' || pathname === '/crm' : isNavActive(pathname, href);

/** Aktívna položka bočného menu: najkonkrétnejšia zhoda (/crm/provizie/vypis/ je Výpis provízií, nie Provízie). */
export function activeSidebarHref(pathname: string, groups: SidebarGroup[]): string | null {
  let best: string | null = null;
  for (const g of groups) for (const i of g.items) {
    if (i.href && isSidebarActive(pathname, i.href) && (!best || i.href.length > best.length)) best = i.href;
  }
  return best;
}
