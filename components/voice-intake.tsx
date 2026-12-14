'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { GuardedForm } from '@/components/guarded-form';
import { MandateFields } from '@/components/mandate-fields';
import { VoiceCapture } from '@/components/voice-capture';

type Draft = Record<string, string | string[]>;
const str = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] ?? '' : v ?? '');

/**
 * Nový nábor z hlasu: maklér nahovorí údaje, server ich prepíše a navrhne formulár Nový nábor. Formulár ostáva úplne pod kontrolou makléra,
 * nábor sa založí až jeho tlačidlom. Prepis sa uloží ako poznámka k náboru (rovnako ako zhrnutie z LV).
 */
export function VoiceIntake({ type, transaction }: { type?: string | undefined; transaction?: string | undefined }) {
  const [draft, setDraft] = useState<{ values: Draft; transcript: string; seq: number } | null>(null);
  const v = draft?.values ?? {};
  return (
    <div className="space-y-6">
      <VoiceCapture title="Nový nábor z hlasu" endpoint="/crm/nabory/novy/hlas/" onResult={(values, transcript) => setDraft((d) => ({ values, transcript, seq: (d?.seq ?? 0) + 1 }))} />
      {draft && (
        <GuardedForm action="/crm/nabory/novy/vytvorit/" pendingLabel="Vytváram nábor a pripravujem pracovný list. Počkajte, nekliknite znova." className="space-y-6" key={draft.seq}>
          <input type="hidden" name="source" value="hlas" />
          <MandateFields
            withLv
            d={{
              type: str(v.property_type) || type, transaction: str(v.transaction) || transaction,
              fullName: str(v.full_name), phone: str(v.phone), email: str(v.email), address: str(v.address),
              lvNo: str(v.lv_no), parcelNo: str(v.parcel_no), areaM2: str(v.area_m2),
              lvNote: `Hlasový záznam (prepis): ${draft.transcript}`.slice(0, 2000),
            }}
          />
          <Button type="submit" size="lg">Vytvoriť nábor a otvoriť pracovný list</Button>
        </GuardedForm>
      )}
    </div>
  );
}
