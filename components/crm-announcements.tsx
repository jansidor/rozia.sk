'use client';

import { useActionState, useState, useTransition } from 'react';
import { Megaphone, Pin } from 'lucide-react';
import { postAnnouncement, readAnnouncements, removeAnnouncement, type AnnounceState } from '@/app/crm/chat-actions';
import { ANNOUNCE_BODY_MAX, ANNOUNCE_TITLE_MAX } from '@/lib/crm/chat';

export interface AnnounceItem { id: string; title: string; body: string; pinned: boolean; created_at: string; author: string; read: boolean }
export interface Reader { name: string; read_at: string | null }

const fmt = new Intl.DateTimeFormat('sk-SK', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Bratislava' });

/** Zoznam oznamov. Neprečítaný oznam má tlačidlo „Prečítal som“; admin vidí, kto oznam už prečítal. */
export function AnnouncementList({ items, readers, isAdmin, compact = false }: { items: AnnounceItem[]; readers?: Record<string, Reader[]>; isAdmin: boolean; compact?: boolean }) {
  const [read, setRead] = useState<Set<string>>(() => new Set(items.filter((i) => i.read).map((i) => i.id)));
  const [pending, start] = useTransition();
  const mark = (id: string) => start(async () => { await readAnnouncements([id]); setRead((s) => new Set(s).add(id)); });

  if (items.length === 0) return <p className="text-muted">Zatiaľ nie sú žiadne oznamy.</p>;
  return (
    <ul className="space-y-3">
      {items.map((a) => {
        const isRead = read.has(a.id);
        const rs = readers?.[a.id];
        const done = rs?.filter((r) => r.read_at).length ?? 0;
        return (
          <li key={a.id} className={`rounded-xl border p-4 ${isRead ? 'border-subtle bg-white' : 'border-green-700 bg-green-50'}`}>
            <p className="flex flex-wrap items-center gap-x-2 font-semibold">
              {a.pinned && <Pin aria-label="Pripnuté" className="size-4 text-green-800" />}
              <span>{a.title}</span>
              {!isRead && <span className="rounded-full bg-green-950 px-2 py-0.5 text-base font-bold text-white">Nový</span>}
            </p>
            <p className="text-base text-muted">{a.author} · {fmt.format(new Date(a.created_at))}</p>
            <p className={`mt-2 whitespace-pre-wrap break-words ${compact ? 'line-clamp-6' : ''}`}>{a.body}</p>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              {!isRead && (
                <button type="button" disabled={pending} onClick={() => mark(a.id)} className="inline-flex min-h-11 items-center rounded-xl bg-green-950 px-4 font-semibold text-white hover:bg-green-900 disabled:opacity-60">Prečítal som</button>
              )}
              {isAdmin && (
                <form action={removeAnnouncement}>
                  <input type="hidden" name="id" value={a.id} />
                  <button type="submit" className="inline-flex min-h-11 items-center px-2 text-danger underline underline-offset-2">Zmazať oznam</button>
                </form>
              )}
            </div>
            {isAdmin && rs && (
              <details className="mt-2">
                <summary className="min-h-11 cursor-pointer py-2 font-semibold text-green-800">Prečítalo {done} z {rs.length}</summary>
                <ul className="mt-1 grid gap-x-6 sm:grid-cols-2">
                  {rs.map((r) => (
                    <li key={r.name} className="flex justify-between gap-3 py-1">
                      <span>{r.name}</span>
                      <span className={r.read_at ? 'text-green-800' : 'text-muted'}>{r.read_at ? `prečítal ${fmt.format(new Date(r.read_at))}` : 'zatiaľ nie'}</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </li>
        );
      })}
    </ul>
  );
}

const INITIAL: AnnounceState = {};

/** Formulár na nový oznam (len admin). */
export function AnnouncementForm() {
  const [state, action, pending] = useActionState(postAnnouncement, INITIAL);
  return (
    <form action={action} key={state.ok ?? 'form'} className="space-y-3 rounded-2xl border border-subtle bg-white p-5 shadow-card">
      <h2 className="flex items-center gap-2 text-xl font-semibold"><Megaphone aria-hidden className="size-5" /> Nový oznam</h2>
      <p className="text-muted">Oznam uvidia všetci kolegovia na Prehľade a v Oznamoch, a dostanú upozornenie do telefónu. Uvidíte, kto ho prečítal.</p>
      <div>
        <label htmlFor="oznam-nadpis" className="block font-medium">Nadpis</label>
        <input id="oznam-nadpis" name="title" required maxLength={ANNOUNCE_TITLE_MAX} className="mt-1 min-h-11 w-full rounded-lg border border-control bg-white px-3 text-base" />
      </div>
      <div>
        <label htmlFor="oznam-text" className="block font-medium">Text</label>
        <textarea id="oznam-text" name="body" required rows={5} maxLength={ANNOUNCE_BODY_MAX} className="mt-1 w-full rounded-lg border border-control bg-white px-3 py-2 text-base" />
      </div>
      <label className="flex min-h-11 items-center gap-3"><input type="checkbox" name="pinned" value="1" className="size-5" /> Pripnúť navrch</label>
      {state.warn && (
        <div role="alert" className="rounded-xl border border-danger bg-danger-bg px-4 py-3 text-danger">
          <p className="font-medium">{state.warn}</p>
          <label className="mt-2 flex min-h-11 items-center gap-3 font-semibold"><input type="checkbox" name="confirm" value="1" className="size-5" /> Áno, chcem ho zverejniť</label>
        </div>
      )}
      {state.error && <p role="alert" className="rounded-xl border border-danger bg-danger-bg px-4 py-3 font-medium text-danger">{state.error}</p>}
      {state.ok && <p role="status" className="rounded-xl border border-success bg-green-50 px-4 py-3 font-medium text-success">{state.ok}</p>}
      <button type="submit" disabled={pending} className="inline-flex min-h-11 items-center rounded-xl bg-green-950 px-5 font-semibold text-white hover:bg-green-900 disabled:opacity-60">{pending ? 'Zverejňujem…' : 'Zverejniť oznam'}</button>
    </form>
  );
}
