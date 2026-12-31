'use client';

import { useActionState } from 'react';
import { updateMandate } from '@/app/crm/actions';
import { Flash } from '@/components/crm-ui';
import { Button } from '@/components/ui/button';
import { inputStyles } from '@/components/ui/field';
import { MANDATE_FORM_INITIAL, type MandateFormState, type MandateValues } from '@/lib/crm/mandate-form';

/** Formulár „Údaje náboru“. Pri chybe ostanú zadané hodnoty vo formulári (nenačítajú sa znova z databázy). */
export function MandateDataForm({ id, saved }: { id: string; saved: MandateValues }) {
  const [state, action, pending] = useActionState<MandateFormState, FormData>(updateMandate, MANDATE_FORM_INITIAL);
  const v = state.values ?? saved;
  const field = (name: keyof MandateValues, label: string, extra: { wide?: boolean; maxLength?: number; decimal?: boolean; required?: boolean } = {}) => (
    <div className={extra.wide ? 'col-span-2' : undefined}>
      <label htmlFor={name} className="mb-1.5 block text-base font-medium">{label}</label>
      <input id={name} name={name} defaultValue={v[name]} required={extra.required} maxLength={extra.maxLength}
        inputMode={extra.decimal ? 'decimal' : undefined} aria-invalid={state.error ? true : undefined} className={inputStyles} />
    </div>
  );
  return (
    // key: po chybe sa formulár vykreslí nanovo so zadanými hodnotami (React po odoslaní formulár inak vráti na pôvodné).
    <form key={state.seq} action={action} className="mt-3 grid grid-cols-2 gap-3">
      {(state.error || state.ok) && <div className="col-span-2"><Flash error={state.error ?? undefined} ok={state.ok ?? undefined} /></div>}
      <input type="hidden" name="id" value={id} />
      {(Object.keys(saved) as (keyof MandateValues)[]).map((k) => <input key={k} type="hidden" name={`orig_${k}`} value={saved[k]} />)}
      {field('title', 'Názov', { wide: true, required: true, maxLength: 200 })}
      {field('address', 'Adresa', { wide: true, maxLength: 300 })}
      {field('parcel_no', 'Parcela', { maxLength: 60 })}
      {field('lv_no', 'List vlastníctva', { maxLength: 60 })}
      {field('area_m2', 'Výmera (m²)', { decimal: true })}
      {field('asking_price', 'Predajná cena (€)', { decimal: true })}
      {field('commission_pct', 'Provízia (%)', { decimal: true })}
      <div className="col-span-2"><Button type="submit" disabled={pending}>{pending ? 'Ukladám…' : 'Uložiť údaje'}</Button></div>
    </form>
  );
}
