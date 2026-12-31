'use client';

import Image from 'next/image';
import Link from '@/components/crm-link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Banknote, BarChart3, ChevronDown, Bell, BookOpen, Building2, CalendarDays, Hourglass, ClipboardList, Coins, FileCheck2, FileMinus, FileSpreadsheet, FileText, FolderOpen,
  Flag, HelpCircle, MessageSquare, Inbox, KanbanSquare, LayoutDashboard, ListChecks, Mail, Megaphone, Menu, NotebookPen, ReceiptText, Settings,
  Scale, ShieldCheck, Store, TrendingUp, Users, UserRound, X, type LucideIcon,
} from 'lucide-react';
import mark from '@/public/logo-mark.png';
import { NAV_TONE, TONE } from '@/lib/crm/tone';
import { activeSidebarHref, type NavIcon, type SidebarGroup } from '@/lib/crm/nav';

const ICONS: Record<NavIcon, LucideIcon> = {
  kpi: BarChart3, academy: BookOpen, overview: LayoutDashboard, pipeline: KanbanSquare, valuation: ClipboardList, unassigned: Inbox,
  property: Building2, listing: Megaphone, clients: UserRound, contracts: FileText, tasks: ListChecks, calendar: CalendarDays, deadlines: Hourglass,
  team: Users, branch: Store, financing: Banknote, commission: Coins, statement: FileSpreadsheet, revenue: TrendingUp, ledger: NotebookPen,
  invoice: ReceiptText, credit: FileMinus, aml: ShieldCheck, 'docs-check': FileCheck2, bell: Bell, settings: Settings, help: HelpCircle,
  'web-leads': Mail,
  legal: Scale, drive: FolderOpen, issue: Flag, chat: MessageSquare,
};

function Brand() {
  return (
    <Link href="/crm/" className="flex min-h-11 items-center gap-2.5 rounded-lg" aria-label="Rozia CRM – prehľad">
      <span className="grid size-10 place-items-center rounded-xl bg-white p-1">
        <Image src={mark} alt="" width={40} height={36} className="h-7 w-auto" />
      </span>
      <span className="font-display text-xl font-extrabold tracking-[0.06em] text-white">ROZIA</span>
    </Link>
  );
}

/** `eager`: hlavné položky (prvá skupina) sa načítajú vopred hneď, ostatné až pri kurzore/dotyku, aby ťuknutie na hlavné menu reagovalo okamžite. */
function Item({ i, current, eager }: { i: SidebarGroup['items'][number]; current: string | null; eager?: boolean }) {
  const Icon = ICONS[i.icon];
  const active = i.href === current;
  return (
    <li>
      <Link
        href={i.href ?? '/crm/'}
        prefetch={eager ? null : undefined}
        aria-current={active ? 'page' : undefined}
        className={
          'group/nav relative flex min-h-12 items-center gap-3 rounded-xl px-2.5 text-base font-medium transition-colors ' +
          (active
            ? 'crm-nav-active bg-gradient-to-r from-white/20 to-white/5 text-white shadow-sm ring-1 ring-white/15 before:absolute before:inset-y-2 before:-left-1.5 before:w-1 before:rounded-full before:bg-green-400'
            : 'text-white/90 hover:bg-white/10 hover:text-white')
        }
      >
        <span aria-hidden className={'grid size-8 shrink-0 place-items-center rounded-lg shadow-sm ring-1 ring-white/20 transition-transform group-hover/nav:scale-110 ' + TONE[NAV_TONE[i.icon]].chip}><Icon className="size-[17px] text-white" /></span>
        <span className="flex-1">{i.label}</span>
        {i.badge ? <span className="rounded-full bg-green-400 px-2 py-0.5 text-base font-bold text-green-950" aria-label={i.icon === 'deadlines' ? `${i.badge} naliehavých` : `${i.badge} neprečítaných`}>{i.badge > 99 ? '99+' : i.badge}</span> : null}
      </Link>
    </li>
  );
}

/** Skladateľná skupina: otvorená, ak je v nej aktívna stránka, inak zložená. Zložená ukáže súčet odznakov (napr. neprečítané notifikácie). */
function FoldGroup({ g, current }: { g: SidebarGroup; current: string | null }) {
  const hasActive = g.items.some((i) => i.href === current);
  const [open, setOpen] = useState(hasActive);
  useEffect(() => { if (hasActive) setOpen(true); }, [hasActive]);
  const badge = g.items.reduce((n, i) => n + (i.badge ?? 0), 0);
  const id = `menu-${g.title}`.replace(/\s+/g, '-');
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-base font-semibold uppercase tracking-[0.08em] text-green-400 hover:bg-white/8"
      >
        <span className="flex-1">{g.title}</span>
        {!open && badge > 0 && <span className="rounded-full bg-green-400 px-2 py-0.5 text-base font-bold normal-case tracking-normal text-green-950" aria-label={`${badge} nových`}>{badge > 99 ? '99+' : badge}</span>}
        <ChevronDown aria-hidden className={'size-4 transition-transform ' + (open ? 'rotate-180' : '')} />
      </button>
      {open && (
        <ul id={id} className="mt-0.5 flex flex-col gap-0.5">
          {g.items.map((i) => <Item key={i.href ?? i.label} i={i} current={current} />)}
        </ul>
      )}
    </div>
  );
}

function Groups({ groups, pathname }: { groups: SidebarGroup[]; pathname: string }) {
  const current = activeSidebarHref(pathname, groups);
  return (
    <nav aria-label="Hlavné menu" className="flex flex-col gap-4">
      {/* najkonkrétnejšia zhoda, aby pri podstránke nesvietili dve položky */}
      {groups.map((g, gi) =>
        g.collapsible && g.title ? (
          <FoldGroup key={g.title} g={g} current={current} />
        ) : (
          <div key={g.title ?? gi}>
            {g.title && <p className="mb-1.5 flex items-center gap-2 px-3 text-base font-semibold uppercase tracking-[0.08em] text-green-400"><span aria-hidden className="size-1.5 rounded-full bg-gradient-to-r from-[#6fa8ff] to-[#5eead4]" />{g.title}</p>}
            <ul className="flex flex-col gap-0.5">
              {g.items.map((i) => <Item key={i.href ?? i.label} i={i} current={current} eager={gi === 0} />)}
            </ul>
          </div>
        ),
      )}
    </nav>
  );
}

/**
 * Tmavý bočný panel CRM. Na počítači (lg+) je pevne vľavo; na mobile a tablete je hore tmavá lišta s tlačidlom Menu,
 * ktoré vysunie ten istý panel zľava. `account` je pätička panelu (meno, rola, odhlásenie) zo servera, `action` je hlavná akcia v mobilnej lište (Nábor).
 */
export function CrmSidebar({ groups, account, action }: { groups: SidebarGroup[]; account: ReactNode; action?: ReactNode }) {
  const pathname = usePathname() ?? '';
  const [open, setOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  // Klávesnica a čítačka: po otvorení ide fokus do panelu, po zatvorení (Esc, krížik, klik mimo) späť na tlačidlo Menu.
  const close = () => {
    setOpen(false);
    menuButton.current?.focus();
  };

  const panel = useRef<HTMLElement>(null);
  const firstPath = useRef(true);

  useEffect(() => setOpen(false), [pathname]);
  // Po prechode na inú stránku ide fokus na hlavný obsah (čítačka ohlási novú stránku, klávesnica nezostane v menu).
  useEffect(() => {
    if (firstPath.current) { firstPath.current = false; return; }
    document.getElementById('crm-obsah')?.focus({ preventScroll: true });
  }, [pathname]);
  useEffect(() => {
    if (!open) return;
    closeButton.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab') {
        const items = Array.from(panel.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled])') ?? []);
        const first = items[0], last = items[items.length - 1];
        if (!first || !last) return;
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        return;
      }
      if (e.key !== 'Escape') return;
      setOpen(false);
      menuButton.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.documentElement.style.overflow = '';
    };
  }, [open]);

  return (
    <>
      {/* Mobil a tablet: horná lišta */}
      <div className="on-dark sticky top-0 z-30 flex min-h-14 no-print items-center justify-between bg-green-950 px-4 pt-[env(safe-area-inset-top)] lg:hidden">
        <Brand />
        <div className="flex items-center gap-1">
          {action}
          <button
            ref={menuButton}
            type="button"
            onClick={() => setOpen(true)}
            aria-expanded={open}
            aria-controls="crm-sidebar"
            className="inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-base font-medium text-white hover:bg-white/10"
          >
            <Menu aria-hidden className="size-5" /> Menu
          </button>
        </div>
      </div>

      {open && <div className="crm-scrim fixed inset-0 z-40 bg-green-950/50 lg:hidden" onClick={close} aria-hidden />}

      <aside
        ref={panel}
        id="crm-sidebar"
        className={
          'on-dark fixed inset-y-0 left-0 z-50 flex w-72 no-print flex-col bg-green-950 bg-[radial-gradient(ellipse_at_top_left,rgb(111_168_255/0.28),transparent_55%),radial-gradient(ellipse_at_bottom_right,rgb(13_148_136/0.22),transparent_50%)] text-white transition-transform duration-200 lg:z-20 lg:translate-x-0 ' +
          (open ? 'visible translate-x-0 shadow-lift' : 'invisible -translate-x-full lg:visible')
        }
        aria-label="Bočný panel"
      >
        <div className="flex min-h-16 shrink-0 items-center justify-between px-4 pt-[env(safe-area-inset-top)] lg:pt-0">
          <Brand />
          <button ref={closeButton} type="button" onClick={close} className="inline-flex size-11 items-center justify-center rounded-lg text-white hover:bg-white/10 lg:hidden" aria-label="Zavrieť menu">
            <X aria-hidden className="size-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto overscroll-contain px-3 pb-4 pt-2 [scrollbar-color:rgb(255_255_255/0.2)_transparent] [scrollbar-width:thin]">
          <Groups groups={groups} pathname={pathname} />
        </div>
        <div className="shrink-0 border-t border-white/10 px-4 py-3">{account}</div>
      </aside>
    </>
  );
}
