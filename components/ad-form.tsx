'use client';

import { useActionState, useRef, useState } from 'react';
import { saveListing } from '@/app/crm/listing-actions';
import { Flash } from '@/components/crm-ui';
import { Button } from '@/components/ui/button';
import { inputStyles } from '@/components/ui/field';
import { AD_FORM_INITIAL, CONDITIONS, ENERGY_CLASSES, transactionOptions, typeOptions, type AdFormState, type AdValues } from '@/lib/crm/ads';

/** Údaje inzerátu. Pri chybe ostanú zadané hodnoty vo formulári. */
export function AdForm({ id, saved }: { id: string; saved: AdValues }) {
  const [state, action, pending] = useActionState<AdFormState, FormData>(saveListing, AD_FORM_INITIAL);
  const v = state.values ?? saved;
  const formRef = useRef<HTMLFormElement>(null);
  const [draft, setDraft] = useState<{ busy: boolean; text: string; error: string }>({ busy: false, text: '', error: '' });
  async function suggest() {
    if (!formRef.current) return;
    setDraft({ busy: true, text: '', error: '' });
    try {
      const res = await fetch(`/crm/inzeraty/${id}/popis/`, { method: 'POST', body: new FormData(formRef.current) });
      const j = (await res.json().catch(() => ({}))) as { text?: string; error?: string };
      setDraft({ busy: false, text: res.ok ? (j.text ?? '') : '', error: res.ok ? '' : (j.error ?? 'Návrh sa nepodaril.') });
    } catch {
      setDraft({ busy: false, text: '', error: 'Návrh sa nepodaril. Skúste to znova.' });
    }
  }
  function useDraft() {
    const el = formRef.current?.elements.namedItem('description');
    if (el instanceof HTMLTextAreaElement) el.value = draft.text;
    setDraft({ busy: false, text: '', error: '' });
  }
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
    <form ref={formRef} key={state.seq} action={action} className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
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
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <button type="button" onClick={suggest} disabled={draft.busy} className="min-h-11 rounded-xl border-2 border-green-950 bg-white px-4 font-semibold hover:bg-green-50 disabled:opacity-60">
            {draft.busy ? 'Píšem návrh…' : 'Navrhnúť popis (AI)'}
          </button>
          <span className="text-base text-muted">Z údajov vyššie, aj neuložených. Návrh vždy skontrolujte.</span>
        </div>
        {draft.error && <p role="alert" className="mt-2 text-base font-medium text-danger">{draft.error}</p>}
        {draft.text && (
          <div className="mt-3 rounded-xl border border-subtle bg-surface p-4" role="status">
            <p className="mb-1 text-base font-semibold">Návrh popisu</p>
            <p className="whitespace-pre-line">{draft.text}</p>
            <div className="mt-3 flex flex-wrap gap-3">
              <button type="button" onClick={useDraft} className="min-h-11 rounded-xl bg-green-950 px-4 font-semibold text-white hover:bg-green-900">Použiť návrh</button>
              <button type="button" onClick={() => setDraft({ busy: false, text: '', error: '' })} className="min-h-11 rounded-xl border-2 border-green-950 bg-white px-4 font-semibold hover:bg-green-50">Zahodiť</button>
            </div>
          </div>
        )}
      </div>
      <div className="col-span-full"><Button type="submit" disabled={pending}>{pending ? 'Ukladám…' : 'Uložiť inzerát'}</Button></div>
    </form>
  );
}
