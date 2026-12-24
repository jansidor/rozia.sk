'use client';

import Link from 'next/link';
import { useRef, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { inputStyles } from '@/components/ui/field';

interface Msg { role: 'user' | 'assistant'; content: string }

/** Adresy /crm/…/ v odpovedi sa zmenia na odkazy, ak ich rola má. */
function withLinks(text: string, links: string[]): ReactNode[] {
  return text.split(/(\/crm\/[a-z0-9\-/]*)/g).map((part, i) =>
    links.includes(part) ? <Link key={i} href={part} className="font-semibold text-green-700 underline underline-offset-4">{part}</Link> : part,
  );
}

/** Rozhovor s pomocníkom. Posiela sa aj adresa stránky, na ktorej používateľ je, aby vedel odpovedať k veci. */
export function AssistantChat({ autoFocus = false }: { autoFocus?: boolean }) {
  const pathname = usePathname();
  const [msgs, setMsgs] = useState<(Msg & { links?: string[] })[]>([]);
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
      const j = (await res.json().catch(() => ({}))) as { text?: string; links?: string[]; error?: string };
      if (res.ok && j.text) setMsgs([...next, { role: 'assistant', content: j.text, links: j.links ?? [] }]);
      else setError(j.error ?? 'Odpoveď sa nepodarila.');
    } catch {
      setError('Odpoveď sa nepodarila. Skúste to znova.');
    } finally {
      setBusy(false);
      setTimeout(() => endRef.current?.scrollIntoView({ block: 'nearest' }), 50);
    }
  }

  return (
    <div>
      {msgs.length > 0 && (
        <div className="mt-3 space-y-3" aria-live="polite">
          {msgs.map((m, i) => (
            <div key={i} className={m.role === 'user' ? 'ml-auto max-w-[85%] rounded-xl bg-green-50 p-3' : 'max-w-[95%] whitespace-pre-line rounded-xl border border-subtle p-3'}>
              {m.role === 'assistant' ? withLinks(m.content, m.links ?? []) : m.content}
            </div>
          ))}
          {busy && <p className="text-muted">Pomocník píše…</p>}
          <div ref={endRef} />
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-danger">{error}</p>}
      <form onSubmit={send} className="mt-3 flex flex-wrap gap-3">
        <label className="sr-only" htmlFor="asistent-q">Vaša otázka</label>
        <input id="asistent-q" autoFocus={autoFocus} value={q} onChange={(e) => setQ(e.target.value)} maxLength={600} placeholder="Napr. Kde nájdem blížiace sa lehoty?" className={`${inputStyles} min-w-0 flex-1`} autoComplete="off" />
        <Button type="submit" disabled={busy || !q.trim()}>Opýtať sa</Button>
      </form>
      {msgs.length > 0 && <button type="button" onClick={() => { setMsgs([]); setError(''); }} className="mt-3 text-green-700 underline underline-offset-4">Nový rozhovor</button>}
    </div>
  );
}

export const ASSISTANT_NOTE = 'Poradí, kde v Rozii čo nájdete a ako postupovať. Nevidí vaše záznamy ani klientov a môže sa mýliť. Nepíšte doňho osobné údaje.';

/** Pomocník v Pomoci: otázka o práci v Rozii. Nevidí záznamy klientov ani obchodov. */
export function HelpAssistant() {
  return (
    <section aria-labelledby="h-asistent" className="rounded-2xl border border-subtle bg-white p-5 shadow-card">
      <h2 id="h-asistent" className="text-xl font-semibold">Opýtajte sa AI Rozia</h2>
      <p className="mt-1 text-muted">{ASSISTANT_NOTE}</p>
      <AssistantChat />
    </section>
  );
}
