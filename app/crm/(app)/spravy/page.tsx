import type { Metadata } from 'next';
import Link from 'next/link';
import { requireStaff } from '@/lib/crm/session';
import { PageTitle } from '@/components/crm-ui';
import { ChatPanel } from '@/components/crm-chat';
import { loadGroupChat, loadNames } from '@/lib/crm/chat-load';
import { personInitials } from '@/lib/crm/chat';
import { ROLE_LABEL, type StaffRole } from '@/lib/crm/nav';

export const metadata: Metadata = { title: 'Správy' };
export const dynamic = 'force-dynamic';

export default async function Messages() {
  const { supa, me } = await requireStaff();
  const [{ people, names }, group] = await Promise.all([loadNames(supa, me), loadGroupChat(supa, 50)]);
  return (
    <>
      <PageTitle lead="Spoločný chat pre všetkých a súkromné správy medzi dvoma kolegami. Súkromnú správu vidí len odosielateľ a príjemca, nikto iný, ani admin.">Správy</PageTitle>
      <div className="grid gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <nav aria-label="Súkromné správy" className="rounded-2xl border border-subtle bg-white p-3 shadow-card">
          <h2 className="px-2 py-1 text-xl font-semibold">Súkromné správy</h2>
          {people.length === 0 ? <p className="px-2 py-2 text-muted">Zatiaľ nemáte kolegov, s ktorými by sa dalo písať.</p> : (
            <ul className="max-h-[32rem] divide-y divide-subtle overflow-y-auto">
              {people.map((p) => (
                <li key={p.id}>
                  <Link href={`/crm/spravy/${p.id}/`} className="flex min-h-12 items-center gap-3 rounded-lg px-2 py-1 hover:bg-green-50">
                    <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-green-950 text-base font-bold text-white">{personInitials(p.full_name)}</span>
                    <span className="min-w-0 flex-1 leading-tight">
                      <span className="block truncate font-medium">{p.full_name}</span>
                      <span className="block text-base text-muted">{ROLE_LABEL[p.role as StaffRole] ?? p.role}</span>
                    </span>
                    {p.unread > 0 && <span className="rounded-full bg-green-500 px-2 py-0.5 text-base font-bold text-green-950" aria-label={`${p.unread} neprečítaných`}>{p.unread}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </nav>
        <section aria-labelledby="spolocny-chat" className="rounded-2xl border border-subtle bg-white p-4 shadow-card">
          <h2 id="spolocny-chat" className="mb-3 text-xl font-semibold">Spoločný chat</h2>
          <ChatPanel mode="group" meId={me.id} isAdmin={me.role === 'admin'} names={names} initial={group.messages} initialFull={group.full} label="Spoločný chat" />
          <p className="mt-3 text-base text-muted">Do chatu nepíšte heslá, rodné čísla ani údaje klientov. Správy v spoločnom chate vidia všetci kolegovia.</p>
        </section>
      </div>
    </>
  );
}
