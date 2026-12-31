'use client';

import Link from '@/components/crm-link';
import { useState } from 'react';
import { ChatPanel } from '@/components/crm-chat';
import { personInitials, type ChatMessage, type ChatPerson } from '@/lib/crm/chat';
import { ROLE_LABEL, type StaffRole } from '@/lib/crm/nav';

/**
 * Chat na Prehľade (je aj nástenkou). Karta vyplní zvyšok výšky stĺpca pod Narodeninami: výšku jej dáva okolitý riadok, správy sa posúvajú vo vnútri.
 * Súkromné správy sú prepínač v hlavičke (Spoločný / Súkromné s počtom neprečítaných), rozhovor sa otvorí na stránke Správy.
 */
export function DashboardChat({ me, people, names, group, groupFull }: {
  me: { id: string; role: string }; people: ChatPerson[]; names: Record<string, string>; group: ChatMessage[]; groupFull: boolean;
}) {
  const [tab, setTab] = useState<'chat' | 'dm'>('chat');
  const unread = people.reduce((a, p) => a + p.unread, 0);
  const tabCls = (on: boolean) => 'inline-flex min-h-11 items-center gap-2 rounded-lg px-4 font-semibold ' + (on ? 'bg-green-950 text-white' : 'text-green-900 hover:bg-green-50');
  return (
    <section aria-label="Chat a súkromné správy" className="relative min-h-[32rem] flex-1 rounded-2xl border border-subtle bg-white shadow-card">
      <div className="absolute inset-0 flex min-h-0 flex-col p-5">
        <div className="mb-3 flex shrink-0 flex-wrap items-center justify-between gap-2">
          <h2 className="text-2xl font-semibold">Chat</h2>
          <div role="tablist" aria-label="Druh správ" className="flex gap-1">
            <button type="button" role="tab" id="tab-chat" aria-selected={tab === 'chat'} aria-controls="panel-chat" onClick={() => setTab('chat')} className={tabCls(tab === 'chat')}>Spoločný</button>
            <button type="button" role="tab" id="tab-dm" aria-selected={tab === 'dm'} aria-controls="panel-dm" onClick={() => setTab('dm')} className={tabCls(tab === 'dm')}>
              Súkromné
              {unread > 0 && <span className={'rounded-full px-2 text-base font-bold ' + (tab === 'dm' ? 'bg-white text-green-950' : 'bg-green-400 text-green-950')} aria-label={`${unread} neprečítaných`}>{unread}</span>}
            </button>
          </div>
        </div>
        <div id="panel-chat" role="tabpanel" aria-labelledby="tab-chat" hidden={tab !== 'chat'} className={tab === 'chat' ? 'flex min-h-0 flex-1 flex-col' : ''}>
          <ChatPanel mode="group" meId={me.id} isAdmin={me.role === 'admin'} names={names} initial={group} initialFull={groupFull} label="Spoločný chat" pace="dashboard" fill />
          <p className="mt-2 shrink-0 text-base text-muted">Nepíšte sem heslá ani rodné čísla. Chat vidia všetci kolegovia.</p>
        </div>
        <div id="panel-dm" role="tabpanel" aria-labelledby="tab-dm" hidden={tab !== 'dm'} className={tab === 'dm' ? 'flex min-h-0 flex-1 flex-col' : ''}>
          <p className="shrink-0 text-base text-muted">Súkromnú správu vidíte len vy a kolega, nikto iný, ani admin.</p>
          <ul className="mt-2 min-h-0 flex-1 divide-y divide-subtle overflow-y-auto">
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
          <Link href="/crm/spravy/" className="mt-2 inline-flex min-h-11 shrink-0 items-center font-semibold text-green-800 underline underline-offset-2">Všetky správy</Link>
        </div>
      </div>
    </section>
  );
}
