'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Send } from 'lucide-react';
import { deleteChat, deleteDirect, markChatRead, markDirectRead, olderChat, olderDirect, pollChat, pollDirect, sendChat, sendDirect } from '@/app/crm/chat-actions';
import { CHAT_MAX, dropMissing, mergeMessages, personInitials, pollDelay, type PollPace, type ChatMessage, type DirectMessage } from '@/lib/crm/chat';

type Msg = { id: string; author_id: string; body: string; created_at: string; read_at?: string | null };

const fmt = new Intl.DateTimeFormat('sk-SK', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Bratislava' });
const dayFmt = new Intl.DateTimeFormat('sk-SK', { dateStyle: 'short', timeZone: 'Europe/Bratislava' });
const timeFmt = new Intl.DateTimeFormat('sk-SK', { timeStyle: 'short', timeZone: 'Europe/Bratislava' });
const when = (iso: string) => (dayFmt.format(new Date(iso)) === dayFmt.format(new Date()) ? timeFmt.format(new Date(iso)) : fmt.format(new Date(iso)));

const fromDirect = (m: DirectMessage): Msg => ({ id: m.id, author_id: m.sender_id, body: m.body, created_at: m.created_at, read_at: m.read_at });
const fromChat = (m: ChatMessage): Msg => ({ id: m.id, author_id: m.author_id, body: m.body, created_at: m.created_at });

interface Props {
  mode: 'group' | 'direct';
  /** Druhá strana súkromného rozhovoru. */
  peerId?: string;
  meId: string;
  isAdmin: boolean;
  /** id → meno (aktívni kolegovia a ja). */
  names: Record<string, string>;
  initial: Msg[];
  initialFull: boolean;
  /** Ako často sa dopytuje: na Prehľade zriedkavejšie (pollDelay). */
  pace?: PollPace;
  /** Vyplní výšku rodiča (karta na Prehľade), zoznam správ sa posúva. */
  fill?: boolean;
  label: string;
}

const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const;

/**
 * Okno chatu: správy sa dopytujú v kolách podľa aktivity, kým je karta viditeľná (bez Realtime a bez dopytovania naprázdno, aby sme nevyčerpali limity Free plánov),
 * a hneď po návrate na kartu. Po nečinnosti sa dopytovanie zastaví (pollDelay). Správa s heslom alebo rodným číslom sa pošle až po potvrdení.
 */
export function ChatPanel({ mode, peerId, meId, isAdmin, names, initial, initialFull, pace = 'thread', fill = false, label }: Props) {
  const [msgs, setMsgs] = useState<Msg[]>(initial);
  const [full, setFull] = useState(initialFull);
  const [text, setText] = useState('');
  const [warn, setWarn] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const busy = useRef(false);
  const lastSeen = useRef<string | null>(initial[initial.length - 1]?.id ?? null);

  const lastActive = useRef(Date.now());
  const lastPoll = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const markRead = useCallback(() => { void (mode === 'group' ? markChatRead() : markDirectRead(peerId ?? '')); }, [mode, peerId]);

  const poll = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    lastPoll.current = Date.now();
    try {
      const r = mode === 'group' ? await pollChat() : await pollDirect(peerId ?? '');
      const fresh = (r.messages as (ChatMessage & DirectMessage)[]).map((m) => (mode === 'group' ? fromChat(m) : fromDirect(m)));
      const ids = new Set(fresh.map((m) => m.id));
      setMsgs((prev) => mergeMessages(dropMissing(prev, r.windowFrom ?? '9999', ids), fresh));
      const last = fresh[fresh.length - 1];
      if (last && last.id !== lastSeen.current) {
        lastSeen.current = last.id;
        if (last.author_id !== meId && document.visibilityState === 'visible') markRead();
      }
    } catch { /* sieť vypadla: skúsi sa znova pri ďalšom kole */ } finally { busy.current = false; }
  }, [mode, peerId, meId, markRead]);

  // Dopytovanie podľa aktivity (pollDelay): kým používateľ niečo robí, ide v kolách; po nečinnosti sa zastaví a obnoví sa pri ďalšej aktivite.
  useEffect(() => {
    markRead();
    let stopped = false;
    const schedule = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      if (stopped || document.visibilityState !== 'visible') return;
      const wait = pollDelay(pace, Date.now() - lastActive.current);
      if (wait === null) return;
      timer.current = setTimeout(async () => { await poll(); schedule(); }, wait);
    };
    const wake = () => {
      const wasIdle = timer.current === null;
      lastActive.current = Date.now();
      // Po prestávke (zastavené dopytovanie alebo návrat na kartu) sa doplní hneď, najviac raz za 5 s.
      if (wasIdle && document.visibilityState === 'visible' && Date.now() - lastPoll.current > 5000) void poll();
      if (wasIdle) schedule();
    };
    const onVisibility = () => { if (document.visibilityState === 'visible') wake(); else if (timer.current) { clearTimeout(timer.current); timer.current = null; } };
    for (const ev of ACTIVITY_EVENTS) document.addEventListener(ev, wake, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', wake);
    schedule();
    return () => {
      stopped = true;
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      for (const ev of ACTIVITY_EVENTS) document.removeEventListener(ev, wake);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', wake);
    };
  }, [poll, markRead, pace]);

  useEffect(() => { const el = list.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }, [msgs]);

  const onScroll = () => { const el = list.current; if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; };

  const send = async (confirmed: boolean) => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true); setError(null);
    const r = mode === 'group' ? await sendChat(body, confirmed) : await sendDirect(peerId ?? '', body, confirmed);
    setSending(false);
    if (r.warn) { setWarn(r.warn); return; }
    if (!r.ok) { setError(r.error ?? 'Správu sa nepodarilo poslať.'); return; }
    setWarn(null); setText(''); stick.current = true;
    void poll();
  };

  const older = async () => {
    const first = msgs[0];
    if (!first) return;
    const r = mode === 'group' ? await olderChat(first.created_at) : await olderDirect(peerId ?? '', first.created_at);
    setFull(r.full);
    const more = (r.messages as (ChatMessage & DirectMessage)[]).map((m) => (mode === 'group' ? fromChat(m) : fromDirect(m)));
    setMsgs((prev) => mergeMessages(prev, more));
  };

  const remove = async (id: string) => {
    setConfirmDel(null);
    const r = mode === 'group' ? await deleteChat(id) : await deleteDirect(id);
    if (!r.ok) setError(r.error ?? 'Správu sa nepodarilo zmazať.');
    else setMsgs((prev) => prev.filter((m) => m.id !== id));
  };

  const lastOwnId = [...msgs].reverse().find((m) => m.author_id === meId)?.id;

  return (
    <div className={fill ? 'flex h-full min-h-0 flex-col' : 'flex flex-col'}>
      <div
        ref={list}
        onScroll={onScroll}
        role="log"
        aria-live="polite"
        aria-label={label}
        tabIndex={0}
        className={`${fill ? 'min-h-0 flex-1' : 'h-[min(32rem,60dvh)]'} space-y-3 overflow-y-auto rounded-xl border border-subtle bg-green-50/50 p-3`}
      >
        {full && <button type="button" onClick={older} className="mx-auto block min-h-11 rounded-lg px-3 font-semibold text-green-800 underline underline-offset-2">Načítať staršie správy</button>}
        {msgs.length === 0 && <p className="py-8 text-center text-muted">{mode === 'group' ? 'Zatiaľ tu nikto nič nenapísal. Začnite vy.' : 'Zatiaľ ste si nenapísali. Pošlite prvú správu.'}</p>}
        {msgs.map((m) => {
          const mine = m.author_id === meId;
          const name = names[m.author_id] ?? 'Bývalý kolega';
          const canDelete = mine || (mode === 'group' && isAdmin);
          return (
            <div key={m.id} className={`flex items-end gap-2 ${mine ? 'flex-row-reverse' : ''}`}>
              {!mine && <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-green-950 text-base font-bold text-white">{personInitials(name)}</span>}
              <div className={`max-w-[85%] rounded-2xl px-4 py-2 ${mine ? 'rounded-br-md bg-green-950 text-white' : 'rounded-bl-md border border-subtle bg-white'}`}>
                {!mine && mode === 'group' && <p className="text-base font-semibold text-green-800">{name}</p>}
                <p className="whitespace-pre-wrap break-words">{m.body}</p>
                <p className={`mt-0.5 flex flex-wrap items-center gap-x-3 text-base ${mine ? 'text-white/75' : 'text-muted'}`}>
                  <span>{when(m.created_at)}{mode === 'direct' && mine && m.id === lastOwnId && m.read_at ? ' · prečítané' : ''}</span>
                  {canDelete && (confirmDel === m.id ? (
                    <span className="inline-flex items-center gap-2">
                      <button type="button" onClick={() => remove(m.id)} className="min-h-11 font-semibold underline underline-offset-2">Naozaj zmazať</button>
                      <button type="button" onClick={() => setConfirmDel(null)} className="min-h-11 underline underline-offset-2">Nie</button>
                    </span>
                  ) : (
                    <button type="button" onClick={() => setConfirmDel(m.id)} className="min-h-11 underline underline-offset-2">Zmazať</button>
                  ))}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      <form data-repeat-ok onSubmit={(e) => { e.preventDefault(); lastActive.current = Date.now(); void send(false); }} className="mt-3 shrink-0 space-y-2">
        <label htmlFor={`chat-${mode}-${pace}`} className="sr-only">{label}: napíšte správu</label>
        <div className="flex items-end gap-2">
          <textarea
            id={`chat-${mode}-${pace}`}
            value={text}
            onChange={(e) => { setText(e.target.value); if (warn) setWarn(null); }}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(false); } }}
            rows={2}
            maxLength={CHAT_MAX}
            placeholder="Napíšte správu (Enter odošle, Shift+Enter nový riadok)"
            className="min-h-11 w-full resize-none rounded-lg border border-control bg-white px-3 py-2 text-base"
          />
          <button type="submit" disabled={sending || text.trim() === ''} className="inline-flex size-12 shrink-0 items-center justify-center rounded-xl bg-green-950 text-white hover:bg-green-900 disabled:opacity-50" aria-label="Poslať správu">
            <Send aria-hidden className="size-5" />
          </button>
        </div>
        {warn && (
          <div role="alert" className="rounded-xl border border-danger bg-danger-bg px-4 py-3 text-danger">
            <p className="font-medium">{warn}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" onClick={() => send(true)} className="inline-flex min-h-11 items-center rounded-xl bg-green-950 px-4 font-semibold text-white hover:bg-green-900">Poslať aj tak</button>
              <button type="button" onClick={() => setWarn(null)} className="inline-flex min-h-11 items-center rounded-xl border-2 border-green-950 px-4 font-semibold text-green-950 hover:bg-green-50">Upraviť správu</button>
            </div>
          </div>
        )}
        {error && <p role="alert" className="rounded-xl border border-danger bg-danger-bg px-4 py-3 font-medium text-danger">{error}</p>}
      </form>
    </div>
  );
}
