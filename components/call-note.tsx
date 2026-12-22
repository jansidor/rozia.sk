'use client';

import { useState } from 'react';
import { VoiceCapture } from '@/components/voice-capture';
import { Button } from '@/components/ui/button';
import { inputStyles } from '@/components/ui/field';
import { saveCall } from '@/app/crm/actions';
import { dueFromDays } from '@/lib/crm/visit';

/** Záznam z hovoru: nadiktované alebo vložené poznámky → zhrnutie a ďalší krok. Maklér návrh upraví a uloží ako poznámku ku klientovi (a úlohu). */
export function CallNote({ clientId, today }: { clientId: string; today: string }) {
  const [draft, setDraft] = useState<{ summary: string; next_step: string; due: string; seq: number } | null>(null);
  return (
    <div>
      <VoiceCapture
        endpoint={`/crm/klienti/${clientId}/hovor/`}
        title="Záznam z hovoru"
        lead="Po hovore nahovorte alebo vložte poznámky, čo klient chce a o čom ste sa dohodli. Rozia urobí zhrnutie a navrhne ďalší krok. Nič sa neuloží, kým to neskontrolujete."
        onResult={(v) => {
          setDraft((p) => ({ summary: String(v.summary ?? ''), next_step: String(v.next_step ?? ''), due: dueFromDays(today, String(v.next_days ?? '0')), seq: (p?.seq ?? 0) + 1 }));
        }}
      />
      {draft && (
        <form key={draft.seq} action={saveCall} className="-mt-3 mb-6 space-y-3 rounded-2xl border border-subtle bg-white p-4 shadow-card">
          <input type="hidden" name="id" value={clientId} />
          <div>
            <label htmlFor="call-summary" className="mb-1.5 block text-base font-medium">Zhrnutie hovoru (poznámka ku klientovi)</label>
            <textarea id="call-summary" name="summary" rows={5} required maxLength={1500} defaultValue={draft.summary} className={inputStyles} />
          </div>
          <div className="grid gap-3 sm:grid-cols-[1fr_12rem_8rem]">
            <div>
              <label htmlFor="call-step" className="mb-1.5 block text-base font-medium">Ďalší krok (úloha, nechajte prázdne, ak netreba)</label>
              <input id="call-step" name="next_step" maxLength={200} defaultValue={draft.next_step} className={inputStyles} />
            </div>
            <div>
              <label htmlFor="call-due" className="mb-1.5 block text-base font-medium">Termín</label>
              <input id="call-due" name="due" type="date" defaultValue={draft.due} className={inputStyles} />
            </div>
            <div>
              <label htmlFor="call-time" className="mb-1.5 block text-base font-medium">Čas</label>
              <input id="call-time" name="time" type="time" className={inputStyles} />
            </div>
          </div>
          <Button type="submit">Uložiť poznámku a úlohu</Button>
        </form>
      )}
    </div>
  );
}
