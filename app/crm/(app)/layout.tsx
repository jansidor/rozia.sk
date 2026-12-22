import Link from 'next/link';
import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { currentSession } from '@/lib/crm/session';
import { CRM_LOGIN } from '@/lib/crm/guard';
import { ROLE_LABEL, sidebarFor } from '@/lib/crm/nav';
import { signOut } from '../actions';
import { LogOut, Plus } from 'lucide-react';
import { Button, ButtonLink } from '@/components/ui/button';
import { CrmSidebar } from '@/components/crm-sidebar';
import { loadOpenDeadlines } from '@/lib/crm/deadline-load';
import { urgentCount } from '@/lib/crm/deadlines';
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
        <form action={signOut} className="mt-6"><Button type="submit" variant="secondary">Odhlásiť</Button></form>
      </main>
    );
  }

  const { data: unreadData } = await s.supa.rpc('unread_notifications');
  const unread = typeof unreadData === 'number' ? unreadData : 0;
  const today = todayBratislava();
  const isBroker = s.me.role === 'broker' || s.me.role === 'admin';
  const urgentDeadlines = isBroker ? urgentCount(await loadOpenDeadlines(s.supa, s.me.id, addDaysIso(today, 4)), today) : 0;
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
      <form action={signOut}>
        <button type="submit" className="inline-flex size-11 items-center justify-center rounded-lg text-white/80 hover:bg-white/10 hover:text-white" aria-label="Odhlásiť" title="Odhlásiť">
          <LogOut aria-hidden className="size-5" />
        </button>
      </form>
    </div>
  );

  return (
    <div className="min-h-dvh bg-surface print:bg-white">
      <a href="#crm-obsah" className="skip-link no-print">Preskočiť na obsah</a>
      <CrmSidebar
        groups={sidebarFor(s.me.role, unread, urgentDeadlines)}
        account={account}
        action={canMandate ? <Link href="/crm/nabory/novy/" className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-green-500 px-3 text-base font-semibold text-green-950 hover:bg-green-400"><Plus aria-hidden className="size-4" /> Nábor</Link> : undefined}
      />
      <div className="lg:pl-72 print:pl-0">
        {canMandate && (
          <div className="sticky top-0 z-20 hidden border-b no-print border-subtle bg-white/95 backdrop-blur lg:block">
            <div className="mx-auto flex max-w-6xl items-center justify-end gap-3 px-4 py-2 sm:px-6 lg:px-8">
              <ButtonLink href="/crm/nabory/novy/" variant="brand" size="sm"><Plus aria-hidden className="size-4" /> Nový nábor nehnuteľnosti</ButtonLink>
            </div>
          </div>
        )}
        <main id="crm-obsah" tabIndex={-1} className="mx-auto max-w-6xl px-4 py-6 outline-none sm:px-6 lg:px-8 lg:py-8">{children}</main>
      </div>
    </div>
  );
}

function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';
}
