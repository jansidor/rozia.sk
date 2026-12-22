'use client';

import { useState } from 'react';
import { VoiceCapture } from '@/components/voice-capture';
import { Button } from '@/components/ui/button';
import { inputStyles } from '@/components/ui/field';
import { saveVisit } from '@/app/crm/actions';
import { dueFromDays } from '@/lib/crm/visit';

/** Záznam z obhliadky: hlas alebo text → zhrnutie a ďalší krok. Maklér návrh upraví a uloží ako poznámku (a úlohu). */
export function VisitNote({ mandateId, today, clientPhone, clientEmail }: { mandateId: string; today: string; clientPhone?: string | null; clientEmail?: string | null }) {
  const [draft, setDraft] = useState<{ summary: string; next_step: string; due: string; message: string; seq: number } | null>(null);
  const [message, setMessage] = useState('');
  const [copied, setCopied] = useState(false);
  const phone = clientPhone?.replace(/[^\d+]/g, '') ?? '';
  return (
    <div>
      <VoiceCapture
        mandateId={mandateId}
        endpoint={`/crm/nabory/${mandateId}/obhliadka/`}
        title="Záznam z obhliadky"
        lead="Nahovorte, ako obhliadka dopadla, alebo vložte poznámky. Rozia urobí zhrnutie a navrhne ďalší krok. Nič sa neuloží, kým to neskontrolujete."
        onResult={(v) => {
          setDraft((p) => ({ summary: String(v.summary ?? ''), next_step: String(v.next_step ?? ''), due: dueFromDays(today, String(v.next_days ?? '0')), message: String(v.client_message ?? ''), seq: (p?.seq ?? 0) + 1 }));
          setMessage(String(v.client_message ?? ''));
          setCopied(false);
        }}
      />
      {draft && (
        <form key={draft.seq} action={saveVisit} className="-mt-3 mb-6 space-y-3 rounded-2xl border border-subtle bg-white p-4 shadow-card">
          <input type="hidden" name="id" value={mandateId} />
          <div>
            <label htmlFor="visit-summary" className="mb-1.5 block text-base font-medium">Zhrnutie obhliadky (poznámka k náboru)</label>
            <textarea id="visit-summary" name="summary" rows={6} required maxLength={1500} defaultValue={draft.summary} className={inputStyles} />
          </div>
          <div className="grid gap-3 sm:grid-cols-[1fr_12rem_8rem]">
            <div>
              <label htmlFor="visit-step" className="mb-1.5 block text-base font-medium">Ďalší krok (úloha, nechajte prázdne, ak netreba)</label>
              <input id="visit-step" name="next_step" maxLength={200} defaultValue={draft.next_step} className={inputStyles} />
            </div>
            <div>
              <label htmlFor="visit-due" className="mb-1.5 block text-base font-medium">Termín</label>
              <input id="visit-due" name="due" type="date" defaultValue={draft.due} className={inputStyles} />
            </div>
            <div>
              <label htmlFor="visit-time" className="mb-1.5 block text-base font-medium">Čas</label>
              <input id="visit-time" name="time" type="time" className={inputStyles} />
            </div>
          </div>
          <div>
            <label htmlFor="visit-message" className="mb-1.5 block text-base font-medium">Správa klientovi po obhliadke (návrh, pošlete ju sami)</label>
            <textarea id="visit-message" name="message" rows={4} maxLength={600} value={message} onChange={(e) => setMessage(e.target.value)} className={inputStyles} />
            {message.trim() && (
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <Button type="button" variant="secondary" size="sm" onClick={() => { void navigator.clipboard?.writeText(message).then(() => setCopied(true)).catch(() => undefined); }}>{copied ? 'Skopírované' : 'Kopírovať'}</Button>
                {phone && <a className="inline-flex min-h-11 items-center font-semibold text-green-800 underline underline-offset-2" href={`sms:${phone}?&body=${encodeURIComponent(message)}`}>Otvoriť v SMS</a>}
                {clientEmail && <a className="inline-flex min-h-11 items-center font-semibold text-green-800 underline underline-offset-2" href={`mailto:${clientEmail}?subject=${encodeURIComponent('Po obhliadke')}&body=${encodeURIComponent(message)}`}>Otvoriť v e-maile</a>}
              </div>
            )}
            <label className="mt-3 flex min-h-11 items-center gap-2 text-base">
              <input type="checkbox" name="remind" value="1" defaultChecked className="size-5" />
              Pripomenúť mi to v Dnes na rade, kým správu neodošlem
            </label>
          </div>
          <Button type="submit">Uložiť poznámku a úlohu</Button>
        </form>
      )}
    </div>
  );
}
