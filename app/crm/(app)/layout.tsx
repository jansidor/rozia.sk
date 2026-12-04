import Link from 'next/link';
import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { currentSession } from '@/lib/crm/session';
import { CRM_LOGIN } from '@/lib/crm/guard';
import { navFor, ROLE_LABEL } from '@/lib/crm/nav';
import { signOut } from '../actions';
import { Button } from '@/components/ui/button';
import { CrmNav } from '@/components/crm-nav';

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

  const nav = navFor(s.me.role);
  return (
    <div className="min-h-dvh">
      <header className="border-b border-subtle bg-white">
        {/* Mobil a tablet: hore názov, účet a odhlásenie, pod tým menu v jednom posúvateľnom riadku. Počítač: všetko v jednom riadku. */}
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-3 px-4 pt-1 lg:gap-x-6 lg:py-2">
          <Link href="/crm/" className="flex min-h-11 items-center text-lg font-semibold">Rozia CRM</Link>
          <div className="order-last w-full lg:order-none lg:w-auto"><CrmNav items={nav} /></div>
          <div className="ml-auto flex min-w-0 flex-1 items-center justify-end gap-2 text-sm lg:flex-none lg:gap-3">
            <Link href="/crm/ucet/" className="flex min-h-11 min-w-0 items-center text-muted hover:text-green-950 hover:underline">
              <span className="truncate">{s.me.fullName}</span><span className="hidden whitespace-pre sm:inline"> · {ROLE_LABEL[s.me.role]}</span>
            </Link>
            <form action={signOut}><Button type="submit" variant="secondary" size="sm">Odhlásiť</Button></form>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-6">{children}</main>
    </div>
  );
}
