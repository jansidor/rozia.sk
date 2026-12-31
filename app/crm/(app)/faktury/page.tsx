import type { Metadata } from 'next';
import Link from '@/components/crm-link';
import { requireStaff } from '@/lib/crm/session';
import { issueInvoice, saveBillingEntity } from '@/app/crm/actions';
import { Empty, Flash, PageTitle, one } from '@/components/crm-ui';
import { inputStyles } from '@/components/ui/field';
import { Button } from '@/components/ui/button';
import {
  INVOICE_KIND_LABEL, INVOICE_STATUS_LABEL, awaitingInvoice, currentEntities, dateLabel, entityGaps, formatIban, money,
  type BillingEntity, type InvoiceRow,
} from '@/lib/crm/invoice';

export const metadata: Metadata = { title: 'Faktúry' };
export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bratislava' }).format(new Date());

type ListRow = Pick<InvoiceRow, 'id' | 'kind' | 'number' | 'mandate_id' | 'broker_id' | 'credited_invoice_id' | 'issue_date' | 'due_date' | 'customer' | 'net' | 'gross' | 'status'>;
interface PendingRow { mandate_id: string; broker_id: string; gross: number; mandate: { title: string; address: string | null } | { title: string; address: string | null }[] | null }

function Field({ id, label, children, hint }: { id: string; label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label htmlFor={id} className="block">
      <span className="mb-1 block font-medium">{label}{hint && <span className="font-normal text-muted"> {hint}</span>}</span>
      {children}
    </label>
  );
}

function EntityForm({ e }: { e: BillingEntity | null }) {
  const v = <K extends keyof BillingEntity>(k: K) => (e?.[k] == null ? '' : String(e[k]));
  return (
    <form action={saveBillingEntity} className="grid gap-3 sm:grid-cols-2">
      {e && <input type="hidden" name="id" value={e.id} />}
      <Field id="e-name" label="Meno alebo obchodné meno"><input id="e-name" name="name" required maxLength={200} defaultValue={v('name')} className={inputStyles} /></Field>
      <Field id="e-trade" label="Značka" hint="(nepovinné)"><input id="e-trade" name="trade_name" maxLength={200} defaultValue={v('trade_name')} className={inputStyles} /></Field>
      <Field id="e-form" label="Právna forma">
        <select id="e-form" name="legal_form" defaultValue={e?.legal_form ?? 'fo'} className={inputStyles}>
          <option value="fo">Fyzická osoba (SZČO)</option>
          <option value="sro">Spoločnosť (s. r. o.)</option>
        </select>
      </Field>
      <Field id="e-ico" label="IČO"><input id="e-ico" name="ico" required inputMode="numeric" defaultValue={v('ico')} className={inputStyles} /></Field>
      <Field id="e-dic" label="DIČ" hint="(doplníte, keď ho dostanete; bez neho sa faktúra nevystaví)"><input id="e-dic" name="dic" inputMode="numeric" defaultValue={v('dic')} className={inputStyles} /></Field>
      <Field id="e-icdph" label="IČ DPH" hint="(SK a 10 číslic, kým nie ste platiteľ, nechajte prázdne)"><input id="e-icdph" name="ic_dph" defaultValue={v('ic_dph')} className={inputStyles} /></Field>
      <Field id="e-vatfrom" label="Platiteľ DPH od" hint="(dátum dodania od tohto dňa sa účtuje 23 % DPH)"><input id="e-vatfrom" name="vat_payer_from" type="date" defaultValue={v('vat_payer_from')} className={inputStyles} /></Field>
      <Field id="e-street" label="Ulica a číslo"><input id="e-street" name="street" required maxLength={200} defaultValue={v('street')} className={inputStyles} /></Field>
      <Field id="e-city" label="Mesto"><input id="e-city" name="city" required maxLength={100} defaultValue={v('city')} className={inputStyles} /></Field>
      <Field id="e-zip" label="PSČ"><input id="e-zip" name="zip" required maxLength={20} defaultValue={v('zip')} className={inputStyles} /></Field>
      <Field id="e-iban" label="IBAN" hint="(bez neho sa faktúra nevystaví)"><input id="e-iban" name="iban" defaultValue={formatIban(e?.iban)} className={inputStyles} /></Field>
      <Field id="e-bic" label="BIC" hint="(nepovinné)"><input id="e-bic" name="bic" defaultValue={v('bic')} className={inputStyles} /></Field>
      <Field id="e-bank" label="Banka" hint="(nepovinné)"><input id="e-bank" name="bank_name" defaultValue={v('bank_name')} className={inputStyles} /></Field>
      <Field id="e-email" label="E-mail na faktúre" hint="(nepovinné)"><input id="e-email" name="email" type="email" defaultValue={v('email')} className={inputStyles} /></Field>
      <Field id="e-from" label="Platí od"><input id="e-from" name="valid_from" type="date" required defaultValue={v('valid_from') || today()} className={inputStyles} /></Field>
      <Field id="e-to" label="Platí do" hint="(prázdne = doteraz)"><input id="e-to" name="valid_to" type="date" defaultValue={v('valid_to')} className={inputStyles} /></Field>
      <label className="flex min-h-11 items-center gap-2 sm:col-span-2">
        <input type="checkbox" name="payouts_issuer" value="1" defaultChecked={e?.payouts_issuer ?? true} className="size-5" />
        <span>Z tohto subjektu sa vyplácajú provízie</span>
      </label>
      <div className="sm:col-span-2"><Button type="submit">Uložiť vystavovateľa</Button></div>
    </form>
  );
}

export default async function Invoices({ searchParams }: { searchParams: Promise<{ ok?: string; chyba?: string; upravit?: string }> }) {
  const sp = await searchParams;
  const { supa, me } = await requireStaff('broker', 'admin', 'finance');
  const isAdmin = me.role === 'admin';
  const editId = isAdmin && sp.upravit && UUID.test(sp.upravit) ? sp.upravit : null;

  const [inv, ent, com, staff] = await Promise.all([
    supa.from('invoices')
      .select('id, kind, number, mandate_id, broker_id, credited_invoice_id, issue_date, due_date, customer, net, gross, status')
      .order('issue_date', { ascending: false }).order('number', { ascending: false }).limit(500),
    isAdmin || me.role === 'finance'
      ? supa.from('billing_entities').select('id, name, trade_name, legal_form, valid_from, valid_to, payouts_issuer, ico, dic, ic_dph, vat_payer_from, street, city, zip, iban, bic, bank_name, email, active').order('valid_from', { ascending: false }).limit(50)
      : Promise.resolve({ data: null, error: null }),
    isAdmin
      ? supa.from('deal_commissions').select('mandate_id, broker_id, gross, mandate:mandates(title, address)').order('closed_at', { ascending: false }).limit(1000)
      : Promise.resolve({ data: null, error: null }),
    isAdmin ? supa.from('staff').select('id, full_name').limit(500) : Promise.resolve({ data: null }),
  ]);
  const rows = (inv.data ?? []) as unknown as ListRow[];
  const entities = (ent.data ?? []) as unknown as (BillingEntity & { active: boolean })[];
  const valid = currentEntities(entities, today());
  const current = valid[0] ?? null;
  const ready = valid.filter((x) => entityGaps(x).length === 0);
  const incomplete = valid.filter((x) => entityGaps(x).length > 0);
  const pending = awaitingInvoice((com.data ?? []) as unknown as PendingRow[], rows);
  const names = new Map(((staff.data ?? []) as { id: string; full_name: string }[]).map((s) => [s.id, s.full_name]));
  const numberOf = new Map(rows.map((r) => [r.id, r.number]));
  const editing = editId ? entities.find((x) => x.id === editId) ?? null : null;
  const canIssue = ready.length > 0;

  return (
    <>
      <PageTitle lead={isAdmin ? 'Faktúry za provízie z uzavretých obchodov. PDF získate tlačou stránky faktúry.' : 'Faktúry a dobropisy k vašim obchodom.'}>Faktúry</PageTitle>
      <Flash ok={sp.ok} error={sp.chyba ?? (inv.error ? 'Faktúry sa nepodarilo načítať.' : undefined)} />
      <p className="mb-6"><Link href="/crm/faktury/makleri/" className="font-semibold text-green-700 underline-offset-4 hover:underline">{me.role === 'broker' ? 'Nahrať moju faktúru za výplatu provízie' : 'Faktúry makléra'}</Link></p>

      {isAdmin && (
        <section aria-labelledby="vystavovatel-nadpis" id="vystavovatel" className="mb-8 rounded-2xl border border-subtle bg-white p-4 shadow-card">
          <h2 id="vystavovatel-nadpis" className="text-xl font-semibold">Vystavovateľ</h2>
          {valid.length > 0 ? (
            <>
              <p className="mt-1 text-muted">Vystavovateľov môže platiť viac naraz. Pri každej faktúre vyberiete, kto ju vystavuje. Každý má vlastný číselný rad faktúr (FA) a dobropisov (DB).</p>
              <ul className="mt-2 space-y-2">
                {valid.map((x) => {
                  const g = entityGaps(x);
                  return (
                    <li key={x.id}>
                      <strong>{x.name}</strong>{x.trade_name ? ` (${x.trade_name})` : ''}, IČO {x.ico}{x.dic ? `, DIČ ${x.dic}` : ''}. {x.ic_dph && x.vat_payer_from ? `Platiteľ DPH od ${dateLabel(x.vat_payer_from)}.` : 'Neplatiteľ DPH: faktúry sú bez DPH.'}
                      {g.length > 0 && <span role="status" className="mt-1 block rounded-xl border border-warning bg-warning-bg px-3 py-2 font-medium text-warning">Ostrú faktúru zatiaľ nevystavíte, chýba: {g.join(', ')}.</span>}
                    </li>
                  );
                })}
              </ul>
            </>
          ) : (
            <p className="mt-1 text-muted">Zatiaľ nie je nastavený žiadny vystavovateľ.</p>
          )}
          <details className="mt-3" open={!current || Boolean(editing) || incomplete.length > 0}>
            <summary className="min-h-11 cursor-pointer py-2 font-semibold text-green-700">{current || editing ? 'Upraviť alebo pridať vystavovateľa' : 'Nastaviť vystavovateľa'}</summary>
            <p className="mb-3 text-muted">Staré faktúry ostanú s pôvodnými údajmi. Ďalšieho vystavovateľa pridáte novým záznamom s iným IČO. Pri zmene údajov toho istého IČO s novou platnosťou pridajte nový záznam s inou platnosťou.</p>
            <EntityForm e={editing} key={editing?.id ?? 'novy'} />
            {entities.length > 0 && (
              <ul className="mt-4 space-y-1">
                {entities.map((x) => (
                  <li key={x.id}>
                    <Link href={`/crm/faktury/?upravit=${x.id}#vystavovatel`} className="font-semibold text-green-700 underline-offset-4 hover:underline">{x.name}</Link>
                    <span className="text-muted"> · od {dateLabel(x.valid_from)}{x.valid_to ? ` do ${dateLabel(x.valid_to)}` : ''}</span>
                  </li>
                ))}
              </ul>
            )}
          </details>
        </section>
      )}

      {isAdmin && pending.length > 0 && (
        <section aria-labelledby="na-vystavenie-nadpis" id="na-vystavenie" className="mb-8">
          <h2 id="na-vystavenie-nadpis" className="mb-3 text-xl font-semibold">Na vystavenie</h2>
          {!canIssue && <p className="mb-3 text-muted">Najprv doplňte údaje vystavovateľa vyššie (DIČ a IBAN).</p>}
          <ul className="space-y-3">
            {pending.map((c) => {
              const m = one(c.mandate);
              return (
                <li key={c.mandate_id} className="rounded-2xl border border-subtle bg-white p-4 shadow-card">
                  <Link href={`/crm/nabory/${c.mandate_id}/`} className="text-lg font-semibold underline-offset-4 hover:underline">{m?.title ?? 'Nábor'}</Link>
                  <span className="block text-muted">{[names.get(c.broker_id), m?.address].filter(Boolean).join(' · ')}</span>
                  <form action={issueInvoice} className={`mt-3 grid gap-3 sm:items-end ${ready.length > 1 ? 'sm:grid-cols-[1fr_16rem_auto]' : 'sm:grid-cols-[1fr_auto]'}`}>
                    <input type="hidden" name="id" value={c.mandate_id} />
                    <Field id={`d-${c.mandate_id}`} label="Popis na faktúre" hint={`(nepovinné, suma ${money(c.gross)} bez DPH)`}>
                      <input id={`d-${c.mandate_id}`} name="description" maxLength={300} className={inputStyles} />
                    </Field>
                    {ready.length > 1 && (
                      <Field id={`v-${c.mandate_id}`} label="Vystavovateľ">
                        <select id={`v-${c.mandate_id}`} name="entity" required defaultValue="" className={inputStyles}>
                          <option value="" disabled>Vyberte vystavovateľa</option>
                          {ready.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                        </select>
                      </Field>
                    )}
                    {ready.length === 1 && <input type="hidden" name="entity" value={ready[0]?.id} />}
                    <Button type="submit" disabled={!canIssue}>Vystaviť faktúru</Button>
                  </form>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section aria-labelledby="zoznam" className="mb-8">
        <h2 id="zoznam" className="mb-3 text-xl font-semibold">Vystavené doklady</h2>
        {rows.length === 0 ? (
          <Empty>Zatiaľ žiadna faktúra.</Empty>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-subtle bg-white shadow-card">
            <table className="tabular w-full min-w-[44rem] text-left">
              <thead className="text-muted">
                <tr>
                  <th scope="col" className="px-4 py-2 font-medium">Číslo</th>
                  <th scope="col" className="px-4 py-2 font-medium">Odberateľ</th>
                  <th scope="col" className="px-4 py-2 font-medium">Vystavená</th>
                  <th scope="col" className="px-4 py-2 text-right font-medium">Spolu</th>
                  <th scope="col" className="px-4 py-2 font-medium">Stav</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-t border-subtle align-top">
                    <th scope="row" className="px-4 py-2 font-semibold">
                      <Link href={`/crm/faktury/${r.id}/`} className="underline-offset-4 hover:underline">{r.number}</Link>
                      <span className="block font-normal text-muted">
                        {INVOICE_KIND_LABEL[r.kind]}{r.credited_invoice_id ? ` k ${numberOf.get(r.credited_invoice_id) ?? 'faktúre'}` : ''}
                      </span>
                    </th>
                    <td className="px-4 py-2">{r.customer?.name ?? '–'}{isAdmin && r.broker_id && <span className="block text-muted">{names.get(r.broker_id)}</span>}</td>
                    <td className="px-4 py-2 whitespace-nowrap">{dateLabel(r.issue_date)}{r.kind === 'faktura' && <span className="block text-muted">splatná {dateLabel(r.due_date)}</span>}</td>
                    <td className="px-4 py-2 text-right whitespace-nowrap">{r.kind === 'dobropis' ? '−' : ''}{money(r.gross)}</td>
                    <td className="px-4 py-2">{r.kind === 'faktura' ? INVOICE_STATUS_LABEL[r.status] : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
