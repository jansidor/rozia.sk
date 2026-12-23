import { inputStyles } from '@/components/ui/field';

export interface ProfileValues {
  full_name: string; email: string; phone?: string | null; birth_date?: string | null; billing_name?: string | null; ico?: string | null;
  dic?: string | null; ic_dph?: string | null; address?: string | null; zip?: string | null; city?: string | null; past_closed_cases?: number | null;
}

function Field({ id, label, name, value, type = 'text', max, wide, step, min }: { step?: string; min?: string; id: string; label: string; name: string; value?: string | number | null; type?: string; max?: number; wide?: boolean }) {
  return (
    <div className={wide ? 'sm:col-span-2' : undefined}>
      <label htmlFor={id} className="mb-1.5 block text-base font-medium">{label}</label>
      <input id={id} name={name} type={type} defaultValue={value ?? ''} maxLength={max} step={step} min={min} className={inputStyles} />
    </div>
  );
}

/** Osobné a fakturačné údaje ako na karte používateľa v pôvodnom CRM. Používa Môj účet aj zoznam Používatelia. */
export function StaffProfileFields({ prefix, v }: { prefix: string; v: ProfileValues }) {
  const id = (n: string) => `${prefix}-${n}`;
  return (
    <>
      <Field id={id('name')} label="Meno a priezvisko" name="full_name" value={v.full_name} max={120} />
      <div>
        <label htmlFor={id('email')} className="mb-1.5 block text-base font-medium">E-mail (zároveň prihlasovacie meno)</label>
        <input id={id('email')} value={v.email} readOnly className={`${inputStyles} bg-green-50`} />
      </div>
      <Field id={id('phone')} label="Telefónne číslo" name="phone" type="tel" value={v.phone} max={40} />
      <Field id={id('birth')} label="Dátum narodenia" name="birth" type="date" value={v.birth_date} />
      <h3 className="pt-2 text-lg font-semibold sm:col-span-2">Fakturačné údaje</h3>
      <Field id={id('billing')} label="Názov firmy / SZČO" name="billing_name" value={v.billing_name} max={160} wide />
      <Field id={id('ico')} label="IČO" name="ico" value={v.ico} max={12} />
      <Field id={id('dic')} label="DIČ" name="dic" value={v.dic} max={14} />
      <Field id={id('icdph')} label="IČ DPH" name="ic_dph" value={v.ic_dph} max={16} />
      <Field id={id('address')} label="Adresa" name="address" value={v.address} max={200} />
      <Field id={id('zip')} label="PSČ" name="zip" value={v.zip} max={12} />
      <Field id={id('city')} label="Mesto" name="city" value={v.city} max={100} />
      <Field id={id('past')} label="Počet uzavretých prípadov v minulosti" name="past" type="number" step="0.5" min="0" value={v.past_closed_cases ?? 0} />
    </>
  );
}
