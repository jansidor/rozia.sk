import Link from 'next/link';
import { ArrowLeft, Lock } from 'lucide-react';
import { ChatPanel } from '@/components/crm-chat';
import { PageTitle } from '@/components/crm-ui';
import { personInitials, splitPeople, type ChatMessage, type ChatPerson } from '@/lib/crm/chat';
import { ROLE_LABEL, type StaffRole } from '@/lib/crm/nav';

/** Zobrazenie stránok a bloku na Prehľade bez prístupu do databázy (údaje dodá volajúci), aby sa dali vykresliť aj s ukážkovými údajmi. */
interface Me { id: string; role: string }

function PersonRow({ p }: { p: ChatPerson }) {
  return (
    <li>
      <Link href={`/crm/spravy/${p.id}/`} className="flex min-h-12 items-center gap-3 rounded-lg px-2 py-1 hover:bg-green-50">
        <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-green-950 text-base font-bold text-white">{personInitials(p.full_name)}</span>
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block truncate font-medium">{p.full_name}</span>
          <span className="block text-base text-muted">{ROLE_LABEL[p.role as StaffRole] ?? p.role}</span>
        </span>
        {p.unread > 0 && <span className="rounded-full bg-green-400 px-2 py-0.5 text-base font-bold text-green-950" aria-label={`${p.unread} neprečítaných`}>{p.unread}</span>}
      </Link>
    </li>
  );
}

/**
 * Spoločný chat a zoznam kolegov na súkromné správy; rovnaké je na stránke Správy aj na Prehľade (chat je aj nástenka).
 * Na mobile je chat navrchu a zoznam kratší (neprečítané, zvyšok po rozbalení); na počítači je zoznam vľavo s vlastným posúvaním.
 */
export function MessagesBoard({ me, people, names, group, groupFull, onDashboard = false }: {
  me: Me; people: ChatPerson[]; names: Record<string, string>; group: ChatMessage[]; groupFull: boolean; onDashboard?: boolean;
}) {
  const { top, rest } = splitPeople(people);
  return (
    <div className="grid gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
      <nav aria-label="Súkromné správy" className="order-2 rounded-2xl border border-subtle bg-white p-3 shadow-card lg:order-1 lg:self-start">
        <h2 className="px-2 py-1 text-xl font-semibold">Súkromné správy</h2>
        {people.length === 0 ? <p className="px-2 py-2 text-muted">Zatiaľ nemáte kolegov, s ktorými by sa dalo písať.</p> : (
          <>
            <ul className="hidden max-h-[32rem] divide-y divide-subtle overflow-y-auto lg:block">{people.map((p) => <PersonRow key={p.id} p={p} />)}</ul>
            <div className="lg:hidden">
              <ul className="divide-y divide-subtle">{top.map((p) => <PersonRow key={p.id} p={p} />)}</ul>
              {rest.length > 0 && (
                <details className="mt-1">
                  <summary className="min-h-11 cursor-pointer px-2 py-2 font-semibold text-green-800">Ďalší kolegovia ({rest.length})</summary>
                  <ul className="divide-y divide-subtle">{rest.map((p) => <PersonRow key={p.id} p={p} />)}</ul>
                </details>
              )}
            </div>
          </>
        )}
      </nav>
      <section aria-label="Spoločný chat" className="order-1 rounded-2xl border border-subtle bg-white p-4 shadow-card lg:order-2">
        <h2 className="mb-3 text-xl font-semibold">Spoločný chat a nástenka</h2>
        <ChatPanel mode="group" meId={me.id} isAdmin={me.role === 'admin'} names={names} initial={group} initialFull={groupFull} label="Spoločný chat" pace={onDashboard ? 'dashboard' : 'thread'} />
        <p className="mt-3 text-base text-muted">Do chatu nepíšte heslá, rodné čísla ani údaje klientov. Správy v spoločnom chate vidia všetci kolegovia.</p>
      </section>
    </div>
  );
}

export function MessagesView(props: { me: Me; people: ChatPerson[]; names: Record<string, string>; group: ChatMessage[]; groupFull: boolean }) {
  return (
    <>
      <PageTitle lead="Spoločný chat pre všetkých a súkromné správy medzi dvoma kolegami. Súkromnú správu vidí len odosielateľ a príjemca, nikto iný, ani admin.">Správy</PageTitle>
      <MessagesBoard {...props} />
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
