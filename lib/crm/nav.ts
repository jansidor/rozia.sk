export type StaffRole = 'broker' | 'admin' | 'finance' | 'lawyer';

export interface NavItem { href: string; label: string }

export const ROLE_LABEL: Record<StaffRole, string> = { broker: 'Maklér', admin: 'Admin', finance: 'Financie', lawyer: 'Právnik' };

export const AVAILABILITY_LABEL: Record<string, string> = { available: 'Dostupný', away: 'Neprítomný', inactive: 'Neaktívny' };

/** Menu podľa roly. Je to len pohodlie: oprávnenia vynucuje databáza (RLS a funkcie), nie skrytý odkaz. Môj účet je v hlavičke. */
export function navFor(role: StaffRole): NavItem[] {
  switch (role) {
    case 'broker':
      return [
        { href: '/crm/transakcie/', label: 'Transakcie' },
        { href: '/crm/dopyty/', label: 'Dopyty' },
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
        { href: '/crm/disk/', label: 'Google Disk' },
        { href: '/crm/akademia/', label: 'NB Akadémia' },
        { href: '/crm/oznamy/', label: 'Oznamy' },
        { href: '/crm/spravy/', label: 'Správy' },
        { href: '/crm/notifikacie/', label: 'Notifikácie' },
        { href: '/crm/pomoc/', label: 'Pomoc' },
      ];
    case 'admin':
      return [
        { href: '/crm/pridelenie/', label: 'Na pridelenie' },
        { href: '/crm/transakcie/', label: 'Transakcie' },
        { href: '/crm/dopyty/', label: 'Dopyty' },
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
        { href: '/crm/disk/', label: 'Google Disk' },
        { href: '/crm/tim/', label: 'Používatelia' },
        { href: '/crm/akademia/', label: 'NB Akadémia' },
        { href: '/crm/nastavenia/', label: 'Nastavenia' },
        { href: '/crm/hlasenia/', label: 'Hlásenia problémov' },
        { href: '/crm/oznamy/', label: 'Oznamy' },
        { href: '/crm/spravy/', label: 'Správy' },
        { href: '/crm/notifikacie/', label: 'Notifikácie' },
        { href: '/crm/pomoc/', label: 'Pomoc' },
      ];
    case 'finance':
      return [
        { href: '/crm/financovanie/', label: 'Financovanie' },
        { href: '/crm/faktury/', label: 'Faktúry' },
        { href: '/crm/dobropisy/', label: 'Dobropisy' },
        { href: '/crm/oznamy/', label: 'Oznamy' },
        { href: '/crm/spravy/', label: 'Správy' },
        { href: '/crm/notifikacie/', label: 'Notifikácie' },
        { href: '/crm/pomoc/', label: 'Pomoc' },
      ];
    case 'lawyer':
      return [
        { href: '/crm/pravnik/', label: 'Žiadosti o zmluvy' },
        { href: '/crm/oznamy/', label: 'Oznamy' },
        { href: '/crm/spravy/', label: 'Správy' },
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
 * Bočné menu v skupinách.
 * `icon` je názov ikony z lucide-react (mapuje ho components/crm-sidebar.tsx).
 */
export type NavIcon =
  | 'kpi' | 'academy' | 'overview' | 'pipeline' | 'valuation' | 'unassigned' | 'property' | 'listing' | 'clients' | 'contracts' | 'tasks' | 'calendar' | 'deadlines'
  | 'team' | 'financing' | 'commission' | 'statement' | 'revenue' | 'ledger' | 'invoice' | 'credit'
  | 'aml' | 'docs-check' | 'bell' | 'settings' | 'help' | 'web-leads' | 'legal' | 'drive' | 'issue' | 'announce' | 'chat';

export interface SidebarItem { label: string; icon: NavIcon; href?: string; badge?: number }
/** `collapsible`: skupina sa dá zložiť a predvolene je zložená, kým v nej nie je aktívna stránka (menej položiek naraz pre nového makléra). */
export interface SidebarGroup { title: string | null; items: SidebarItem[]; collapsible?: boolean }

/**
 * Menu zoradené podľa dňa makléra: hore to, čo rieši každý deň (Prehľad, Úlohy, Kalendár, Termíny), potom obchody,
 * peniaze a zvyšok zložené. Položky bez hotového modulu sa nezobrazujú (žiadne „Čoskoro“).
 */
export function sidebarFor(role: StaffRole, unread = 0, urgentDeadlines = 0, messages: { dm?: number; chat?: number; announce?: number } = {}): SidebarGroup[] {
  const real = new Map(navFor(role).map((i) => [i.href, i.label]));
  const link = (href: string, icon: NavIcon, label?: string): SidebarItem[] => (real.has(href) ? [{ href, label: label ?? real.get(href)!, icon }] : []);
  const withBadge = (items: SidebarItem[], n: number): SidebarItem[] => items.map((i) => (n > 0 ? { ...i, badge: n } : i));
  const talk: SidebarItem[] = [
    ...withBadge(link('/crm/oznamy/', 'announce'), messages.announce ?? 0),
    ...withBadge(link('/crm/spravy/', 'chat'), (messages.dm ?? 0) + (messages.chat ?? 0)),
  ];
  const bell: SidebarItem[] = link('/crm/notifikacie/', 'bell').map((i) => (unread > 0 ? { ...i, badge: unread } : i));

  if (role === 'lawyer') {
    return [{ title: null, items: [...link('/crm/pravnik/', 'legal'), ...talk, ...bell, ...link('/crm/pomoc/', 'help')] }];
  }
  // Poradie a názvy podľa pôvodného CRM NajBývania (Dashboard, Transakcie, Nehnuteľnosti, Dopyty, Klienti, Kalendár, Dokumenty,
  // Používatelia, Nastavenia). Funkcie, ktoré pôvodné CRM nemá (Úlohy, Pipeline, Provízie…), ostávajú v skupinách pod ním.
  const main: SidebarItem[] = [
    { href: '/crm/', label: 'Dashboard', icon: 'overview' },
    ...link('/crm/transakcie/', 'revenue'),
    ...link('/crm/nabory/', 'property', 'Nehnuteľnosti'),
    ...link('/crm/dopyty/', 'web-leads'),
    ...link('/crm/klienti/', 'clients'),
    ...link('/crm/kalendar/', 'calendar'),
  ];
  const documents: SidebarItem[] = [
    ...link('/crm/sablony/', 'contracts', 'Vzory dokumentov'),
    ...link('/crm/disk/', 'drive'),
    ...link('/crm/doklady/', 'docs-check'),
    ...link('/crm/aml/', 'aml'),
    ...link('/crm/pravnik/', 'legal'),
  ];
  const admin: SidebarItem[] = [
    ...link('/crm/tim/', 'team'),
    ...link('/crm/akademia/', 'academy'),
    ...link('/crm/nastavenia/', 'settings'),
  ];
  const work: SidebarItem[] = [
    ...link('/crm/pridelenie/', 'unassigned'),
    ...link('/crm/ocenenia/', 'valuation'),
    ...link('/crm/nepridelene/', 'unassigned'),
    ...link('/crm/ulohy/', 'tasks'),
    ...link('/crm/terminy/', 'deadlines').map((i) => (urgentDeadlines > 0 ? { ...i, badge: urgentDeadlines } : i)),
    ...link('/crm/pipeline/', 'pipeline'),
    ...link('/crm/inzeraty/', 'listing'),
  ];
  const money: SidebarItem[] = [
    ...link('/crm/financovanie/', 'financing'),
    ...link('/crm/vykon/', 'kpi'),
    ...link('/crm/provizie/', 'commission'),
    ...(real.has('/crm/provizie/') ? [{ href: '/crm/provizie/vypis/', label: 'Výpis provízií', icon: 'statement' as const }] : []),
    ...link('/crm/faktury/', 'invoice'),
    ...link('/crm/dobropisy/', 'credit'),
    ...link('/crm/dennik/', 'ledger'),
  ];
  const more: SidebarItem[] = [...talk, ...bell, ...link('/crm/hlasenia/', 'issue'), ...link('/crm/pomoc/', 'help')];
  // Finance a právnik majú málo položiek, tam skladanie nemá zmysel.
  const fold = role === 'broker' || role === 'admin';
  const groups: SidebarGroup[] = [
    { title: null, items: main },
    { title: 'Dokumenty', items: documents, ...(fold ? { collapsible: true } : {}) },
    { title: null, items: admin },
    { title: 'Práca v Rozii', items: work },
    { title: 'Peniaze', items: money, ...(fold ? { collapsible: true } : {}) },
    { title: 'Ďalšie', items: more },
  ];
  return groups.filter((g) => g.items.length > 0);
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
