import Link from '@/components/crm-link';
import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { currentSession } from '@/lib/crm/session';
import { CRM_LOGIN } from '@/lib/crm/guard';
import { ROLE_LABEL, sidebarFor } from '@/lib/crm/nav';
import { signOut } from '../actions';
import { LogoutForm } from '@/components/logout-form';
import { DraftSweeper } from '@/components/form-draft';
import { DoubleSubmitGuard } from '@/components/double-submit-guard';
import { LogOut, Plus, Search } from 'lucide-react';
import { Button, ButtonLink } from '@/components/ui/button';
import { CrmSidebar } from '@/components/crm-sidebar';
import { ReportIssue } from '@/components/report-issue';
import { CrmFab } from '@/components/crm-fab';
import { firstNameOf } from '@/lib/crm/meniny';
import { loadOpenDeadlines } from '@/lib/crm/deadline-load';
import { urgentCount } from '@/lib/crm/deadlines';
import { parseUnread } from '@/lib/crm/chat';
import { addDaysIso, todayBratislava } from '@/lib/crm/tasks';

export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }: { children: ReactNode }) {
  const s = await currentSession();
  if (!s.me && s.reason === 'anonymous') redirect(CRM_LOGIN);

  if (!s.me) {
    return (
      <main className="mx-auto max-w-md px-4 py-16">
        <h1 className="text-2xl font-semibold">Účet nemá pridelenú rolu</h1>
        <p className="mt-2 text-muted">Ste prihlásený, ale váš účet ešte nie je zaradený medzi zamestnancov. Požiadajte správcu o pridelenie roly.</p>
        <LogoutForm action={signOut} className="mt-6"><Button type="submit" variant="secondary">Odhlásiť</Button></LogoutForm>
      </main>
    );
  }

  const today = todayBratislava();
  const isBroker = s.me.role === 'broker' || s.me.role === 'admin';
  // Dva dotazy do menu naraz (predtým po jednom za sebou, každá stránka tak čakala o jedno kolo dlhšie).
  const [{ data: unreadData }, { data: msgData }, openDeadlines] = await Promise.all([
    s.supa.rpc('unread_notifications'),
    s.supa.rpc('chat_unread'),
    isBroker ? loadOpenDeadlines(s.supa, s.me.id, addDaysIso(today, 4)) : Promise.resolve([]),
  ]);
  const unread = typeof unreadData === 'number' ? unreadData : 0;
  const urgentDeadlines = isBroker ? urgentCount(openDeadlines, today) : 0;
  const canMandate = s.me.role === 'broker' || s.me.role === 'admin';
  const account = (
    <div className="flex items-center gap-3">
      <Link href="/crm/ucet/" className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg hover:bg-white/8">
        <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-green-500 text-base font-bold text-green-950">{initials(s.me.fullName)}</span>
        <span className="min-w-0 leading-tight">
          <span className="block truncate text-base font-medium text-white">{s.me.fullName}</span>
          <span className="block text-base text-white/70">{ROLE_LABEL[s.me.role]} · Môj účet</span>
        </span>
      </Link>
      <LogoutForm action={signOut}>
        <button type="submit" className="inline-flex size-11 items-center justify-center rounded-lg text-white/80 hover:bg-white/10 hover:text-white" aria-label="Odhlásiť" title="Odhlásiť">
          <LogOut aria-hidden className="size-5" />
        </button>
      </LogoutForm>
    </div>
  );

  return (
    <div className="min-h-dvh bg-surface print:bg-white">
      <DraftSweeper />
      <DoubleSubmitGuard />
      <a href="#crm-obsah" className="skip-link no-print">Preskočiť na obsah</a>
      <CrmSidebar
        groups={sidebarFor(s.me.role, unread, urgentDeadlines, parseUnread(msgData))}
        account={account}
        action={canMandate ? <Link href="/crm/nabory/novy/" className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-green-500 px-3 text-base font-semibold text-green-950 hover:bg-green-400"><Plus aria-hidden className="size-4" /> Nábor</Link> : undefined}
      />
      <div className="lg:pl-72 print:pl-0">
        {canMandate && (
          <div className="sticky top-0 z-20 hidden border-b no-print border-subtle bg-white/95 backdrop-blur lg:block">
            <div className="mx-auto flex max-w-[88rem] items-center justify-between gap-3 px-4 py-2 sm:px-6 lg:px-8">
              <form action="/crm/hladat/" method="get" role="search" className="flex items-center gap-2">
                <label htmlFor="rychle-hladanie" className="sr-only">Hľadať klienta alebo nehnuteľnosť</label>
                <input id="rychle-hladanie" name="q" type="search" placeholder="Hľadať klienta alebo nehnuteľnosť" className="min-h-11 w-80 rounded-lg border border-subtle bg-white px-3 text-base" />
                <button type="submit" className="inline-flex size-11 items-center justify-center rounded-lg border border-subtle hover:bg-green-50" aria-label="Hľadať"><Search aria-hidden className="size-5" /></button>
              </form>
              <ButtonLink href="/crm/nabory/novy/" variant="brand" size="sm"><Plus aria-hidden className="size-4" /> Nový nábor nehnuteľnosti</ButtonLink>
            </div>
          </div>
        )}
        {canMandate && (
          <form action="/crm/hladat/" method="get" role="search" className="no-print mx-auto flex max-w-[88rem] items-center gap-2 px-4 pt-4 sm:px-6 lg:hidden">
            <label htmlFor="rychle-hladanie-m" className="sr-only">Hľadať klienta alebo nehnuteľnosť</label>
            <input id="rychle-hladanie-m" name="q" type="search" placeholder="Hľadať klienta alebo nehnuteľnosť" className="min-h-11 w-full rounded-lg border border-subtle bg-white px-3 text-base" />
            <button type="submit" className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg border border-subtle bg-white" aria-label="Hľadať"><Search aria-hidden className="size-5" /></button>
          </form>
        )}
        <main id="crm-obsah" tabIndex={-1} className="mx-auto max-w-[88rem] px-4 pb-24 pt-6 outline-none sm:px-6 lg:px-8 lg:pb-24 lg:pt-8">{children}</main>
      </div>
      <ReportIssue />
      <CrmFab role={s.me.role} firstName={firstNameOf(s.me.fullName)} />
    </div>
  );
}

function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';
}
