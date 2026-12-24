'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { inputStyles } from '@/components/ui/field';
import { sendSellerReport } from '@/app/crm/actions';

/** Správa pre predávajúceho jedným klikom: návrh z obhliadok a úloh, maklér ho upraví a pošle (e-mail, SMS alebo skopíruje). */
export function SellerReport({ mandateId, subject, draft, clientEmail, clientPhone }: { mandateId: string; subject: string; draft: string; clientEmail?: string | null; clientPhone?: string | null }) {
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState(draft);
  const [copied, setCopied] = useState(false);
  const phone = clientPhone?.replace(/[^\d+]/g, '') ?? '';
  return (
    <section id="sprava-predavajucemu" className="mb-6 rounded-2xl border border-subtle bg-white p-4 shadow-card" aria-labelledby="sprava-predavajucemu-h">
      <h2 id="sprava-predavajucemu-h" className="text-lg font-semibold">Správa pre predávajúceho</h2>
      <p className="mt-1 text-base text-muted">Rozia zloží prehľad obhliadok a ďalších krokov. Pred odoslaním ho skontrolujte, najmä či v texte nie sú mená alebo údaje záujemcov.</p>
      {!open ? (
        <Button type="button" className="mt-3" variant="secondary" onClick={() => { setBody(draft); setOpen(true); }}>Pripraviť správu</Button>
      ) : (
        <form action={sendSellerReport} className="mt-3 space-y-3">
          <input type="hidden" name="id" value={mandateId} />
          <label htmlFor="seller-report-body" className="block text-base font-medium">Text správy</label>
          <textarea id="seller-report-body" name="body" rows={14} required maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)} className={inputStyles} />
          <div className="flex flex-wrap items-center gap-3">
            {clientEmail ? <Button type="submit">Odoslať e-mailom</Button> : <span className="text-base text-muted">Klient nemá e-mail.</span>}
            <Button type="button" variant="secondary" onClick={() => { void navigator.clipboard?.writeText(body).then(() => setCopied(true)).catch(() => undefined); }}>{copied ? 'Skopírované' : 'Kopírovať'}</Button>
            {phone && <a className="inline-flex min-h-11 items-center font-semibold text-green-800 underline underline-offset-2" href={`sms:${phone}?&body=${encodeURIComponent(body)}`}>Otvoriť v SMS</a>}
            {clientEmail && <a className="inline-flex min-h-11 items-center font-semibold text-green-800 underline underline-offset-2" href={`mailto:${clientEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`}>Otvoriť v e-mailovej aplikácii</a>}
          </div>
        </form>
      )}
    </section>
  );
}
