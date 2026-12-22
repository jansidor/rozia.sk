'use client';

import { useActionState } from 'react';
import { saveListing } from '@/app/crm/listing-actions';
import { Flash } from '@/components/crm-ui';
import { Button } from '@/components/ui/button';
import { inputStyles } from '@/components/ui/field';
import { AD_FORM_INITIAL, CONDITIONS, ENERGY_CLASSES, transactionOptions, typeOptions, type AdFormState, type AdValues } from '@/lib/crm/ads';

/** Údaje inzerátu. Pri chybe ostanú zadané hodnoty vo formulári. */
export function AdForm({ id, saved }: { id: string; saved: AdValues }) {
  const [state, action, pending] = useActionState<AdFormState, FormData>(saveListing, AD_FORM_INITIAL);
  const v = state.values ?? saved;
  const label = (name: keyof AdValues, text: string) => <label htmlFor={name} className="mb-1.5 block text-base font-medium">{text}</label>;
  const input = (name: keyof AdValues, text: string, extra: { cls?: string; max?: number; mode?: 'decimal' | 'numeric'; required?: boolean } = {}) => (
    <div className={extra.cls}>
      {label(name, text)}
      <input id={name} name={name} defaultValue={v[name]} maxLength={extra.max} inputMode={extra.mode} required={extra.required} className={inputStyles} />
    </div>
  );
  const select = (name: keyof AdValues, text: string, options: readonly { value: string; label: string }[], empty: string | null) => (
    <div>
      {label(name, text)}
      <select id={name} name={name} defaultValue={v[name]} className={inputStyles}>
        {empty !== null && <option value="">{empty}</option>}
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
  return (
    <form key={state.seq} action={action} className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
      {(state.error || state.ok) && <div className="col-span-full"><Flash error={state.error ?? undefined} ok={state.ok ?? undefined} /></div>}
      <input type="hidden" name="id" value={id} />
      {input('title', 'Názov inzerátu', { cls: 'col-span-full', max: 200, required: true })}
      {select('transaction', 'Transakcia', transactionOptions, null)}
      {select('property_type', 'Typ nehnuteľnosti', typeOptions, 'Vyberte typ')}
      {input('locality', 'Obec', { max: 120 })}
      {input('street', 'Ulica (interné)', { max: 200 })}
      {input('price', 'Cena (€)', { mode: 'decimal' })}
      <label className="flex min-h-11 items-center gap-2 self-end py-2.5">
        <input type="checkbox" name="price_on_request" value="1" defaultChecked={v.price_on_request === '1'} className="size-5 shrink-0" /> Cena dohodou
      </label>
      {input('area_m2', 'Úžitková plocha (m²)', { mode: 'decimal' })}
      {input('land_area_m2', 'Pozemok (m²)', { mode: 'decimal' })}
      {input('rooms', 'Počet izieb', { mode: 'decimal' })}
      {input('floor', 'Poschodie')}
      {select('condition', 'Stav', CONDITIONS, 'Neuvedený')}
      {select('energy_class', 'Energetická trieda', ENERGY_CLASSES.map((e) => ({ value: e, label: e })), 'Neuvedená')}
      <div className="col-span-full">
        {label('description', 'Popis')}
        <textarea id="description" name="description" rows={12} maxLength={10000} defaultValue={v.description} className={inputStyles} />
      </div>
      <div className="col-span-full"><Button type="submit" disabled={pending}>{pending ? 'Ukladám…' : 'Uložiť inzerát'}</Button></div>
    </form>
  );
}
