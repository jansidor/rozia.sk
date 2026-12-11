import { inputStyles } from '@/components/ui/field';
import { PROPERTY_TYPES, TRANSACTIONS } from '@/lib/crm/mandate';

export const tile = 'flex cursor-pointer flex-col gap-1 rounded-2xl border-2 border-subtle bg-white p-4 shadow-card hover:border-green-700 has-[:checked]:border-green-950 has-[:checked]:bg-green-50 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-green-700';

export interface MandateDefaults {
  type?: string | undefined; transaction?: string | undefined; fullName?: string; phone?: string; email?: string; address?: string;
  lvNo?: string; parcelNo?: string; areaM2?: string; lvNote?: string;
}

/** Polia formulára Nový nábor; rovnaké pre režim Ručne aj Z listu vlastníctva (tam s predvyplnenými údajmi z LV). */
export function MandateFields({ d = {}, withLv = false, onTypeChange }: { d?: MandateDefaults; withLv?: boolean; onTypeChange?: (v: string) => void }) {
  return (
    <>
      <fieldset>
        <legend className="mb-2 text-lg font-semibold">Čo idete naberať?</legend>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {PROPERTY_TYPES.map((t) => (
            <label key={t.value} className={tile}>
              <span className="flex items-center gap-2 text-lg font-semibold">
                <input type="radio" name="property_type" value={t.value} required defaultChecked={d.type === t.value} onChange={onTypeChange ? () => onTypeChange(t.value) : undefined} className="size-5 shrink-0 accent-green-950" />
                {t.label}
              </span>
              <span className="text-muted">{t.hint}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-2 text-lg font-semibold">Predaj alebo prenájom</legend>
        <div className="flex flex-wrap gap-3">
          {TRANSACTIONS.map((t) => (
            <label key={t.value} className={`${tile} flex-row items-center px-5 py-3`}>
              <input type="radio" name="transaction" value={t.value} defaultChecked={(d.transaction ?? 'predaj') === t.value} className="size-5 shrink-0 accent-green-950" />
              <span className="font-medium">{t.label}</span>
            </label>
          ))}
        </div>
        <p className="mt-2 text-muted">Každý nábor dostane AML dotazník a zmluvu o sprostredkovaní podľa transakcie.</p>
      </fieldset>

      <fieldset className="rounded-2xl border border-subtle bg-white p-4 shadow-card">
        <legend className="px-1 text-lg font-semibold">Klient</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><label htmlFor="full_name" className="mb-1.5 block font-medium">Meno a priezvisko</label><input id="full_name" name="full_name" required maxLength={120} autoComplete="off" defaultValue={d.fullName} className={inputStyles} /></div>
          <div><label htmlFor="phone" className="mb-1.5 block font-medium">Telefón</label><input id="phone" name="phone" type="tel" maxLength={40} autoComplete="off" defaultValue={d.phone} className={inputStyles} /></div>
          <div><label htmlFor="email" className="mb-1.5 block font-medium">E-mail</label><input id="email" name="email" type="email" maxLength={200} autoComplete="off" defaultValue={d.email} className={inputStyles} /></div>
          <div className="sm:col-span-2"><label htmlFor="address" className="mb-1.5 block font-medium">Adresa nehnuteľnosti</label><input id="address" name="address" maxLength={300} defaultValue={d.address} className={inputStyles} /></div>
        </div>
        <p className="mt-2 text-muted">Ak už máte klienta s rovnakým telefónom alebo e-mailom, nábor sa priradí jemu.</p>
      </fieldset>

      {withLv && (
        <fieldset className="rounded-2xl border border-subtle bg-white p-4 shadow-card">
          <legend className="px-1 text-lg font-semibold">Kataster</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            <div><label htmlFor="lv_no" className="mb-1.5 block font-medium">List vlastníctva</label><input id="lv_no" name="lv_no" maxLength={60} defaultValue={d.lvNo} className={inputStyles} /></div>
            <div><label htmlFor="parcel_no" className="mb-1.5 block font-medium">Parcela</label><input id="parcel_no" name="parcel_no" maxLength={60} defaultValue={d.parcelNo} className={inputStyles} /></div>
            <div><label htmlFor="area_m2" className="mb-1.5 block font-medium">Výmera (m²)</label><input id="area_m2" name="area_m2" inputMode="decimal" maxLength={12} defaultValue={d.areaM2} className={inputStyles} /></div>
            <div className="sm:col-span-3">
              <label htmlFor="lv_note" className="mb-1.5 block font-medium">Poznámka k náboru (zhrnutie z LV alebo prepis hlasu)</label>
              <textarea id="lv_note" name="lv_note" rows={6} maxLength={2000} defaultValue={d.lvNote} className={inputStyles} />
            </div>
          </div>
        </fieldset>
      )}
    </>
  );
}
