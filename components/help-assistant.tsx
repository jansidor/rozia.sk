'use client';

import Link from '@/components/crm-link';
import { useRef, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { inputStyles } from '@/components/ui/field';

interface Msg { role: 'user' | 'assistant'; content: string }
interface Proposal { kind: string; id: string; title: string; change: Record<string, string>; lines: { label: string; from: string; to: string }[]; hint?: string; href?: string }
type Shown = Msg & { warning?: string; links?: string[]; proposals?: (Proposal & { state?: 'saving' | 'done' | 'error'; note?: string })[] };

/** Adresy /crm/…/ v odpovedi sa zmenia na odkazy, ak ich rola má. */
function withLinks(text: string, links: string[]): ReactNode[] {
  return text.split(/(\/crm\/[a-z0-9\-/]*)/g).map((part, i) =>
    links.includes(part) || /^\/crm\/nabory\/[0-9a-f-]{36}\/$/i.test(part) ? <Link key={i} href={part} className="font-semibold text-green-700 underline underline-offset-4">{part}</Link> : part,
  );
}

/** Rozhovor s pomocníkom. Posiela sa aj adresa stránky, na ktorej používateľ je, aby vedel odpovedať k veci. */
export function AssistantChat({ autoFocus = false, firstName = '' }: { autoFocus?: boolean; firstName?: string }) {
  const pathname = usePathname();
  const [msgs, setMsgs] = useState<Shown[]>([]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const question = q.trim();
    if (!question || busy) return;
    const next = [...msgs, { role: 'user' as const, content: question }];
    setMsgs(next); setQ(''); setBusy(true); setError('');
    try {
      const res = await fetch('/crm/pomoc/ask/', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ page: pathname, messages: next.map(({ role, content }) => ({ role, content })) }),
      });
      const j = (await res.json().catch(() => ({}))) as { text?: string; links?: string[]; proposals?: Proposal[]; warning?: string; error?: string };
      if (res.ok && j.text) setMsgs([...next, { role: 'assistant', content: j.text, links: j.links ?? [], proposals: j.proposals ?? [], warning: j.warning }]);
      else setError(j.error ?? 'Odpoveď sa nepodarila.');
    } catch {
      setError('Odpoveď sa nepodarila. Skúste to znova.');
    } finally {
      setBusy(false);
      setTimeout(() => endRef.current?.scrollIntoView({ block: 'nearest' }), 50);
    }
  }

  /** Potvrdenie návrhu zmeny inzerátu: až teraz sa zmena zapíše. */
  async function confirm(mi: number, pi: number, ok: boolean) {
    const patch = (state: 'saving' | 'done' | 'error' | undefined, note?: string) =>
      setMsgs((cur) => cur.map((m, i) => (i === mi ? { ...m, proposals: m.proposals?.map((p, k) => (k === pi ? { ...p, state, note } : p)) } : m)));
    const p = msgs[mi]?.proposals?.[pi];
    if (!p) return;
    if (!ok) { patch('done', 'Zmena sa neuložila.'); return; }
    patch('saving');
    try {
      const res = await fetch('/crm/pomoc/zmena/', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: p.kind, id: p.id, change: p.change }) });
      const j = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (res.ok) patch('done', j.message ?? 'Hotovo.');
      else patch('error', j.error ?? 'Zmena sa nepodarila.');
    } catch {
      patch('error', 'Zmena sa nepodarila. Skúste to znova.');
    }
  }

  return (
    <div>
      {msgs.length === 0 && firstName && <p className="mt-3 font-semibold">Ahoj {firstName}, ako ti môžem pomôcť?</p>}
      {msgs.length > 0 && (
        <div className="mt-3 space-y-3" aria-live="polite">
          {msgs.map((m, i) => (
            <div key={i} className={m.role === 'user' ? 'ml-auto max-w-[85%] rounded-xl bg-green-50 p-3' : 'max-w-[95%] whitespace-pre-line rounded-xl border border-subtle p-3'}>
              {m.role === 'assistant' ? withLinks(m.content, m.links ?? []) : m.content}
              {m.warning && <p role="status" className="mt-3 rounded-xl border border-subtle p-3 whitespace-normal">{m.warning}</p>}
              {m.proposals?.map((p, pi) => (
                <div key={p.id} className="mt-3 rounded-xl bg-green-50 p-3 whitespace-normal">
                  <p className="font-semibold">Navrhovaná zmena: {p.title}</p>
                  <ul className="mt-1">{p.lines.map((l) => <li key={l.label}>{l.label}: {l.from} → <strong>{l.to}</strong></li>)}</ul>
                  {p.hint && p.state !== 'done' && <p className="mt-1">{p.hint}</p>}
                  {p.state === 'done' || p.state === 'error' ? (
                    <p role={p.state === 'error' ? 'alert' : 'status'} className={`mt-2 ${p.state === 'error' ? 'text-danger' : 'font-semibold'}`}>{p.note}</p>
                  ) : null}
                  {p.href && p.state === 'done' && p.note !== 'Zmena sa neuložila.' && <p className="mt-1"><Link href={p.href} className="font-semibold text-green-700 underline underline-offset-4">Otvoriť inzerát</Link></p>}
                  {p.state === 'done' || p.state === 'error' ? null : (
                    <div className="mt-2 flex flex-wrap gap-3">
                      <Button type="button" disabled={p.state === 'saving'} onClick={() => confirm(i, pi, true)}>Potvrdiť zmenu</Button>
                      <button type="button" disabled={p.state === 'saving'} onClick={() => confirm(i, pi, false)} className="text-green-700 underline underline-offset-4">Zrušiť</button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          ))}
          {busy && <p className="text-muted">Pomocník píše…</p>}
          <div ref={endRef} />
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-danger">{error}</p>}
      <form data-repeat-ok onSubmit={send} className="mt-3 flex flex-wrap gap-3">
        <label className="sr-only" htmlFor="asistent-q">Vaša otázka</label>
        <input id="asistent-q" autoFocus={autoFocus} value={q} onChange={(e) => setQ(e.target.value)} maxLength={600} placeholder="Napr. Kde nájdem lehoty? Alebo: čo mám dnes" className={`${inputStyles} min-w-0 flex-1`} autoComplete="off" />
        <Button type="submit" disabled={busy || !q.trim()}>Opýtať sa</Button>
      </form>
      {msgs.length > 0 && <button type="button" onClick={() => { setMsgs([]); setError(''); }} className="mt-3 text-green-700 underline underline-offset-4">Nový rozhovor</button>}
    </div>
  );
}

export const ASSISTANT_NOTE = 'Poradí, kde v Rozii čo nájdete a ako postupovať. Nevidí klientov a môže sa mýliť. Makléri s ním môžu meniť svoje inzeráty, pridávať úlohy a udalosti a meniť termíny náborov. Každú zmenu treba potvrdiť tlačidlom. Nepíšte doňho osobné údaje ani mená klientov, uveďte radšej nehnuteľnosť.';

/** Pomocník v Pomoci: otázka o práci v Rozii. Nevidí záznamy klientov ani obchodov. */
export function HelpAssistant({ firstName = '' }: { firstName?: string }) {
  return (
    <section aria-labelledby="h-asistent" className="rounded-2xl border border-subtle bg-white p-5 shadow-card">
      <h2 id="h-asistent" className="text-xl font-semibold">Opýtajte sa AI Rozia</h2>
      <p className="mt-1 text-muted">{ASSISTANT_NOTE}</p>
      <AssistantChat firstName={firstName} />
    </section>
  );
}
