'use client';

import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { inputStyles } from '@/components/ui/field';
import { QUICK_KINDS, QUICK_KIND_LABEL, buildQuickMessage, defaultKind, smsHref, whatsappHref, type QuickKind } from '@/lib/crm/quick-message';

const linkStyles = 'inline-flex min-h-11 items-center rounded-xl border-2 border-green-950 bg-white px-4 font-semibold text-green-950 hover:bg-green-50';

/**
 * Hotová správa z mobilu: potvrdenie obhliadky, pripomienka alebo poďakovanie.
 * Maklér text upraví a ťukne na WhatsApp alebo SMS, odošle ho sám zo svojho telefónu. Rozia nič neposiela.
 */
export function QuickMessage({ clientName, phone, brokerName, address, date, time, today, label = 'Hotová správa' }: {
  clientName: string | null; phone: string | null; brokerName: string; address?: string | null; date?: string | null; time?: string | null; today: string; label?: string;
}) {
  const [kind, setKind] = useState<QuickKind>(defaultKind(date, today));
  const [d, setD] = useState(date ?? '');
  const [t, setT] = useState(time?.slice(0, 5) ?? '');
  const generated = useMemo(() => buildQuickMessage({ kind, clientName, brokerName, date: d || null, time: t || null, address, today }), [kind, clientName, brokerName, d, t, address, today]);
  const [edited, setEdited] = useState<string | null>(null);
  const text = edited ?? generated;
  const [copied, setCopied] = useState(false);
  const wa = whatsappHref(phone, text);
  const sms = smsHref(phone, text);
  const pick = (k: QuickKind) => { setKind(k); setEdited(null); setCopied(false); };
  return (
    <details className="rounded-xl border border-subtle bg-white">
      <summary className="inline-flex min-h-11 w-full cursor-pointer items-center px-3 font-semibold text-green-800">{label}</summary>
      <div className="space-y-3 border-t border-subtle p-3">
        <div role="group" aria-label="Druh správy" className="flex flex-wrap gap-2">
          {QUICK_KINDS.map((k) => (
            <button key={k} type="button" aria-pressed={kind === k} onClick={() => pick(k)}
              className={'min-h-11 rounded-xl px-3 text-base font-medium ring-1 ring-subtle ' + (kind === k ? 'bg-green-950 text-white' : 'bg-white text-green-950 hover:bg-green-50')}>{QUICK_KIND_LABEL[k]}</button>
          ))}
        </div>
        {kind !== 'podakovanie' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block"><span className="mb-1 block text-base font-medium">Dátum obhliadky</span><input type="date" value={d} onChange={(e) => { setD(e.target.value); setEdited(null); }} className={inputStyles} /></label>
            <label className="block"><span className="mb-1 block text-base font-medium">Čas</span><input type="time" value={t} onChange={(e) => { setT(e.target.value); setEdited(null); }} className={inputStyles} /></label>
          </div>
        )}
        <label className="block">
          <span className="mb-1 block text-base font-medium">Text správy (môžete upraviť)</span>
          <textarea rows={6} maxLength={600} value={text} onChange={(e) => { setEdited(e.target.value); setCopied(false); }} className={inputStyles} />
        </label>
        <div className="flex flex-wrap items-center gap-2">
          {wa && <a className={linkStyles} href={wa} target="_blank" rel="noopener noreferrer">Otvoriť WhatsApp</a>}
          {sms && <a className={linkStyles} href={sms}>Otvoriť SMS</a>}
          <Button type="button" variant="secondary" onClick={() => { void navigator.clipboard?.writeText(text).then(() => setCopied(true)).catch(() => undefined); }}>{copied ? 'Skopírované' : 'Kopírovať'}</Button>
        </div>
        {!wa && <p className="text-base text-muted">{phone ? 'Telefónne číslo klienta nemá platný tvar. Opravte ho v detaile klienta, alebo správu skopírujte.' : 'Klient nemá telefón. Doplňte ho v detaile klienta, alebo správu skopírujte.'}</p>}
        <p className="text-base text-muted">Správu odošlete sami zo svojho telefónu, Rozia nič neposiela.</p>
      </div>
    </details>
  );
}
