'use client';

import { useActionState, useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { Flag, X } from 'lucide-react';
import { reportIssue, type IssueState } from '@/app/crm/actions';
import { ISSUE_MAX } from '@/lib/crm/issue-limits';

const INITIAL: IssueState = {};

/** Tlačidlo „Nahlásiť problém“ vpravo dole na každej stránke CRM. Posiela sa stránka (len cesta) a text, ktorý používateľ napíše. */
export function ReportIssue() {
  const pathname = usePathname();
  const dialog = useRef<HTMLDialogElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const [state, action, pending] = useActionState(reportIssue, INITIAL);

  useEffect(() => { if (state.ok && area.current) area.current.value = ''; }, [state.ok]);

  // Stránky s vlastnou pevnou spodnou lištou (pracovný list) tlačidlo nezakrývame; Pomoc a e-mail podpory ostávajú.
  if (pathname.includes('/pracovny-list/')) return null;
  return (
    <div className="no-print">
      <button
        type="button"
        onClick={() => dialog.current?.showModal()}
        className="fixed bottom-4 left-4 z-30 pb-0 lg:left-[19rem] inline-flex min-h-11 items-center gap-2 rounded-full border border-green-950/15 bg-white px-4 text-base font-semibold text-green-950 shadow-lg hover:bg-green-50"
      >
        <Flag aria-hidden className="size-4" /> Nahlásiť problém
      </button>
      <dialog ref={dialog} aria-labelledby="hlasenie-nadpis" className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-2xl border border-subtle bg-white p-0 shadow-xl backdrop:bg-black/40">
        <form action={action} className="space-y-3 p-5">
          <input type="hidden" name="page" value={pathname} />
          <div className="flex items-start justify-between gap-3">
            <h2 id="hlasenie-nadpis" className="text-xl font-semibold">Nahlásiť problém</h2>
            <button type="button" onClick={() => dialog.current?.close()} className="inline-flex size-11 items-center justify-center rounded-lg hover:bg-green-50" aria-label="Zavrieť"><X aria-hidden className="size-5" /></button>
          </div>
          <p className="text-muted">Napíšte, čo nefunguje alebo čo vás zarazilo. Stránku, na ktorej ste, pošleme spolu s hlásením. Heslá, rodné čísla ani údaje klientov nepíšte.</p>
          <label htmlFor="hlasenie-text" className="block font-medium">Čo sa stalo?</label>
          <textarea id="hlasenie-text" ref={area} name="message" rows={5} required minLength={5} maxLength={ISSUE_MAX} className="w-full rounded-lg border border-control bg-white px-3 py-2 text-base" />
          {state.error && <p role="alert" className="rounded-xl border border-danger bg-danger-bg px-4 py-3 font-medium text-danger">{state.error}</p>}
          {state.ok && <p role="status" className="rounded-xl border border-success bg-green-50 px-4 py-3 font-medium text-success">{state.ok}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => dialog.current?.close()} className="inline-flex min-h-11 items-center rounded-xl border-2 border-green-950 px-5 font-semibold text-green-950 hover:bg-green-50">Zavrieť</button>
            <button type="submit" disabled={pending} className="inline-flex min-h-11 items-center rounded-xl bg-green-950 px-5 font-semibold text-white hover:bg-green-900 disabled:opacity-60">{pending ? 'Odosielam…' : 'Odoslať'}</button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
