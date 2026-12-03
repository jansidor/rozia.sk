import type { ReactNode } from 'react';
import { inputStyles } from '@/components/ui/field';
import { fieldKeys, type Field, type Worksheet, type WorksheetData } from '@/lib/crm/worksheets';

/*
 * Pracovný list ako formulár bez JavaScriptu: na mobile jeden stĺpec a veľké „pilulky“ na ťuknutie, na počítači mriežka.
 * Voľby sú skutočné radio/checkbox prvky (čítačka obrazovky, klávesnica), vzhľad dáva label s :has(:checked).
 */
const pill =
  'inline-flex min-h-11 cursor-pointer select-none items-center gap-2 rounded-full border-2 border-control bg-white px-4 py-2 text-base ' +
  'hover:border-green-700 has-[:checked]:border-green-950 has-[:checked]:bg-green-950 has-[:checked]:text-white ' +
  'has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-green-700 print:border print:has-[:checked]:font-bold print:has-[:checked]:underline';

const str = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] ?? '' : v ?? '');
const list = (v: string | string[] | undefined) => (Array.isArray(v) ? v : v ? [v] : []);

function Label({ htmlFor, children }: { htmlFor?: string; children: ReactNode }) {
  return htmlFor
    ? <label htmlFor={htmlFor} className="mb-1.5 block font-medium">{children}</label>
    : <span className="mb-2 block font-medium">{children}</span>;
}

function FieldInput({ f, d }: { f: Field; d: WorksheetData }) {
  const id = `ws-${f.k}`;
  switch (f.type) {
    case 'text':
      return <div><Label htmlFor={id}>{f.label}</Label><input id={id} name={f.k} maxLength={200} defaultValue={str(d[f.k])} placeholder={f.placeholder} className={inputStyles} /></div>;
    case 'textarea':
      return <div><Label htmlFor={id}>{f.label}</Label><textarea id={id} name={f.k} rows={3} maxLength={2000} defaultValue={str(d[f.k])} placeholder={f.placeholder} className={inputStyles} /></div>;
    case 'number':
      return (
        <div>
          <Label htmlFor={id}>{f.label}{f.unit ? ` (${f.unit})` : ''}</Label>
          <input id={id} name={f.k} inputMode={f.integer ? 'numeric' : 'decimal'} pattern={f.integer ? '[0-9 ]*' : '[0-9 ,.]*'} defaultValue={str(d[f.k])} className={inputStyles} />
        </div>
      );
    case 'one':
    case 'many': {
      const picked = list(d[f.k]);
      return (
        <fieldset>
          <legend className="mb-2 font-medium">{f.label}{f.type === 'many' && <span className="font-normal text-muted"> (aj viac)</span>}</legend>
          <div className="flex flex-wrap gap-2">
            {f.options.map((o) => (
              <label key={o} className={pill}>
                <input type={f.type === 'one' ? 'radio' : 'checkbox'} name={f.k} value={o} defaultChecked={picked.includes(o)} className="sr-only" />
                {o}
              </label>
            ))}
          </div>
          {f.other && (
            <input aria-label={`${f.label} – iné`} name={fieldKeys.other(f.k)} maxLength={200} defaultValue={str(d[fieldKeys.other(f.k)])} placeholder="iné…" className={`${inputStyles} mt-2`} />
          )}
        </fieldset>
      );
    }
    case 'areas':
      return (
        <fieldset>
          <legend className="mb-2 font-medium">{f.label} <span className="font-normal text-muted">(m², prázdne = nie je)</span></legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {f.items.map((it) => {
              const key = fieldKeys.area(f.k, it.k);
              return (
                <div key={it.k}>
                  <label htmlFor={`ws-${key}`} className="mb-1 block text-muted">{it.label}</label>
                  <input id={`ws-${key}`} name={key} inputMode="decimal" pattern="[0-9 ,.]*" defaultValue={str(d[key])} className={inputStyles} />
                </div>
              );
            })}
          </div>
        </fieldset>
      );
  }
}

export function WorksheetFields({ sheet, data }: { sheet: Worksheet; data: WorksheetData }) {
  return (
    <>
      {sheet.sections.map((s, i) => (
        <section key={s.title} aria-labelledby={`ws-s${i}`} className="mb-4 rounded-2xl border border-subtle bg-white p-4 shadow-card sm:p-6">
          <h2 id={`ws-s${i}`} className="mb-4 text-lg font-semibold">{s.title}</h2>
          {/* Mobil: 2 stĺpce, čísla vedľa seba, ostatné na celú šírku. Počítač: 2 až 3 stĺpce. */}
          <div className="grid grid-cols-2 gap-x-3 gap-y-5 sm:gap-x-4 xl:grid-cols-3">
            {s.fields.map((f) => {
              const wide = f.wide || f.type === 'textarea' || f.type === 'areas' || ((f.type === 'one' || f.type === 'many') && f.options.length > 4);
              const span = wide ? 'col-span-2 xl:col-span-3' : f.type === 'number' || f.short ? 'col-span-1 flex flex-col justify-end' : 'col-span-2 md:col-span-1';
              return <div key={f.k} className={span}><FieldInput f={f} d={data} /></div>;
            })}
          </div>
        </section>
      ))}
    </>
  );
}
