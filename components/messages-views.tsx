import Link from 'next/link';
import { ArrowLeft, Lock, MessageSquare } from 'lucide-react';
import { AnnouncementForm, AnnouncementList, type AnnounceItem, type Reader } from '@/components/crm-announcements';
import { ChatPanel } from '@/components/crm-chat';
import { PageTitle } from '@/components/crm-ui';
import { personInitials, type ChatMessage, type ChatPerson } from '@/lib/crm/chat';
import { ROLE_LABEL, type StaffRole } from '@/lib/crm/nav';

/** Zobrazenie stránok a bloku na Prehľade bez prístupu do databázy (údaje dodá volajúci), aby sa dali vykresliť aj s ukážkovými údajmi. */
interface Me { id: string; role: string }

export function DashboardMessagesView({ me, items, readers, names, group, groupFull, unreadDm }: {
  me: Me; items: AnnounceItem[]; readers?: Record<string, Reader[]> | undefined; names: Record<string, string>; group: ChatMessage[]; groupFull: boolean; unreadDm: number;
}) {
  const isAdmin = me.role === 'admin';
  return (
    <div className="mt-6 grid gap-6 xl:grid-cols-2">
      <section aria-labelledby="dash-oznamy" className="rounded-2xl border border-subtle bg-white p-5 shadow-card">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 id="dash-oznamy" className="text-xl font-semibold">Oznamy</h2>
          <Link href="/crm/oznamy/" className="inline-flex min-h-11 items-center font-semibold text-green-800 underline underline-offset-2">{isAdmin ? 'Napísať oznam a všetky' : 'Všetky oznamy'}</Link>
        </div>
        <AnnouncementList items={items.slice(0, 3)} {...(readers ? { readers } : {})} isAdmin={isAdmin} compact />
      </section>
      <section aria-labelledby="dash-chat" className="rounded-2xl border border-subtle bg-white p-5 shadow-card">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 id="dash-chat" className="flex items-center gap-2 text-xl font-semibold"><MessageSquare aria-hidden className="size-5" /> Spoločný chat</h2>
          <Link href="/crm/spravy/" className="inline-flex min-h-11 items-center gap-1.5 font-semibold text-green-800 underline underline-offset-2">
            <Lock aria-hidden className="size-4" /> Súkromné správy{unreadDm > 0 ? ` (${unreadDm} nových)` : ''}
          </Link>
        </div>
        <ChatPanel mode="group" meId={me.id} isAdmin={isAdmin} names={names} initial={group} initialFull={groupFull} compact label="Spoločný chat" />
        <p className="mt-3 text-base text-muted">Nepíšte sem heslá ani rodné čísla. Chat vidia všetci kolegovia.</p>
      </section>
    </div>
  );
}

export function AnnouncementsView({ me, items, readers }: { me: Me; items: AnnounceItem[]; readers?: Record<string, Reader[]> | undefined }) {
  const isAdmin = me.role === 'admin';
  return (
    <>
      <PageTitle lead={isAdmin ? 'Oznamy píšete vy, čítajú ich všetci. Pri každom vidíte, kto ho už prečítal.' : 'Oznamy od manažérov. Nový oznam vidíte aj na Prehľade.'}>Oznamy</PageTitle>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <section aria-label="Zoznam oznamov"><AnnouncementList items={items} {...(readers ? { readers } : {})} isAdmin={isAdmin} /></section>
        {isAdmin && <aside><AnnouncementForm /></aside>}
      </div>
    </>
  );
}

export function MessagesView({ me, people, names, group, groupFull }: { me: Me; people: ChatPerson[]; names: Record<string, string>; group: ChatMessage[]; groupFull: boolean }) {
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
                    {p.unread > 0 && <span className="rounded-full bg-green-400 px-2 py-0.5 text-base font-bold text-green-950" aria-label={`${p.unread} neprečítaných`}>{p.unread}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </nav>
        <section aria-labelledby="spolocny-chat" className="rounded-2xl border border-subtle bg-white p-4 shadow-card">
          <h2 id="spolocny-chat" className="mb-3 text-xl font-semibold">Spoločný chat</h2>
          <ChatPanel mode="group" meId={me.id} isAdmin={me.role === 'admin'} names={names} initial={group} initialFull={groupFull} label="Spoločný chat" />
          <p className="mt-3 text-base text-muted">Do chatu nepíšte heslá, rodné čísla ani údaje klientov. Správy v spoločnom chate vidia všetci kolegovia.</p>
        </section>
      </div>
    </>
  );
}

export function DirectThreadView({ me, peer, names, rows, full }: {
  me: Me; peer: ChatPerson; names: Record<string, string>; rows: { id: string; author_id: string; body: string; created_at: string; read_at: string | null }[]; full: boolean;
}) {
  return (
    <>
      <PageTitle lead={<span className="inline-flex items-center gap-1.5"><Lock aria-hidden className="size-4" /> Súkromné: túto konverzáciu vidíte len vy a {peer.full_name}. Nikto iný, ani admin.</span>}>{peer.full_name}</PageTitle>
      <p className="mb-3"><Link href="/crm/spravy/" className="inline-flex min-h-11 items-center gap-1.5 font-semibold text-green-800 underline underline-offset-2"><ArrowLeft aria-hidden className="size-4" /> Späť na správy</Link></p>
      <section aria-label={`Rozhovor s kolegom ${peer.full_name}`} className="max-w-3xl rounded-2xl border border-subtle bg-white p-4 shadow-card">
        <ChatPanel mode="direct" peerId={peer.id} meId={me.id} isAdmin={false} names={names} initial={rows} initialFull={full} label={`Rozhovor s ${peer.full_name}`} />
        <p className="mt-3 text-base text-muted">Nepíšte sem heslá ani rodné čísla. Správy nie sú šifrované od odosielateľa po príjemcu.</p>
      </section>
    </>
  );
}
