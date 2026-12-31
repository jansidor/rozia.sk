import type { Metadata } from 'next';
import Link from '@/components/crm-link';
import { notFound } from 'next/navigation';
import { ChevronLeft } from 'lucide-react';
import { requireStaff } from '@/lib/crm/session';
import { requestCredit, setInvoicePaid } from '@/app/crm/actions';
import { inputStyles } from '@/components/ui/field';
import { Flash } from '@/components/crm-ui';
import { PrintButton } from '@/components/print-button';
import { Button } from '@/components/ui/button';
import { INVOICE_KIND_LABEL, INVOICE_STATUS_LABEL, dateLabel, formatIban, money, type InvoiceRow, type PartySnapshot } from '@/lib/crm/invoice';
import { TONE } from '@/lib/crm/tone';

export const metadata: Metadata = { title: 'Faktúra' };
export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Line { pos: number; description: string; qty: number; unit_net: number; vat_rate: number; line_net: number }

function Party({ title, p, supplier }: { title: string; p: PartySnapshot; supplier?: boolean }) {
  const address = supplier ? [p.street, [p.zip, p.city].filter(Boolean).join(' ')].filter(Boolean).join(', ') : p.address;
  return (
    <div>
      <h2 className="text-muted font-medium">{title}</h2>
      <p className="mt-1 font-semibold">{p.name}</p>
      {p.trade_name && <p>{p.trade_name}</p>}
      {address && <p>{address}</p>}
      {p.ico && <p>IČO: {p.ico}</p>}
      {p.dic && <p>DIČ: {p.dic}</p>}
      {p.ic_dph && <p>IČ DPH: {p.ic_dph}</p>}
      {p.email && <p>{p.email}</p>}
    </div>
  );
}

export default async function InvoiceDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; chyba?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!UUID.test(id)) notFound();
  const { supa, me } = await requireStaff('broker', 'admin', 'finance');
  const { data } = await supa.from('invoices').select('*').eq('id', id).maybeSingle();
  if (!data) notFound();
  const inv = data as unknown as InvoiceRow;
  const [{ data: lineData }, { data: credited }, { data: creditsData }, { data: pendingData }] = await Promise.all([
    supa.from('invoice_lines').select('pos, description, qty, unit_net, vat_rate, line_net').eq('invoice_id', id).order('pos'),
    inv.credited_invoice_id ? supa.from('invoices').select('number, issue_date').eq('id', inv.credited_invoice_id).maybeSingle() : Promise.resolve({ data: null }),
    inv.kind === 'faktura' ? supa.from('invoices').select('id, number, net').eq('credited_invoice_id', id) : Promise.resolve({ data: null }),
    inv.kind === 'faktura' ? supa.from('credit_requests').select('id').eq('invoice_id', id).eq('status', 'caka') : Promise.resolve({ data: null }),
  ]);
  const creditNotes = (creditsData ?? []) as { id: string; number: string; net: number }[];
  const creditLeft = Math.round((Number(inv.net) - creditNotes.reduce((sum, c) => sum + Number(c.net), 0)) * 100) / 100;
  const hasPending = ((pendingData ?? []) as unknown[]).length > 0;
  const canRequestCredit = inv.kind === 'faktura' && me.role !== 'finance' && creditLeft > 0 && !hasPending;
  const lines = (lineData ?? []) as unknown as Line[];
  const isAdmin = me.role === 'admin';
  const paid = inv.status === 'uhradena';
  const isCredit = inv.kind === 'dobropis';
  const creditedRef = credited as { number: string; issue_date: string } | null;
  const vatPayer = Boolean(inv.supplier.vat_payer);
  const sign = isCredit ? '−' : '';

  return (
    <>
      <div className="no-print">
        <Link href="/crm/faktury/" className="mb-3 inline-flex min-h-11 items-center gap-1 font-semibold text-green-700 underline-offset-4 hover:underline">
          <ChevronLeft aria-hidden className="size-4" /> Faktúry
        </Link>
        <Flash ok={sp.ok} error={sp.chyba} />
        <div className="mb-4 flex flex-wrap gap-2">
          <PrintButton>Tlačiť alebo uložiť PDF</PrintButton>
          {isAdmin && !isCredit && (
            <form action={setInvoicePaid}>
              <input type="hidden" name="id" value={inv.id} />
              <input type="hidden" name="paid" value={paid ? '0' : '1'} />
              <Button type="submit" variant={paid ? 'quiet' : 'secondary'}>{paid ? 'Vrátiť medzi neuhradené' : 'Označiť ako uhradenú'}</Button>
            </form>
          )}
        </div>
      </div>

      <article aria-labelledby="faktura-nadpis" className="rounded-2xl border border-subtle bg-white p-5 shadow-card print:border-0 print:p-0 print:shadow-none">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-subtle pb-4">
          <div>
            <h1 id="faktura-nadpis" className="text-2xl font-semibold">{INVOICE_KIND_LABEL[inv.kind]} č. {inv.number}</h1>
            {isCredit && creditedRef && <p className="text-muted">Opravuje faktúru č. {creditedRef.number} zo dňa {dateLabel(creditedRef.issue_date)}</p>}
          </div>
          {!isCredit && <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 font-semibold ring-1 ring-inset no-print ${paid ? TONE.emerald.badge : TONE.amber.badge}`}>{INVOICE_STATUS_LABEL[inv.status]}</span>}
        </div>

        <div className="grid gap-6 py-4 sm:grid-cols-2">
          <Party title="Dodávateľ" p={inv.supplier} supplier />
          <Party title="Odberateľ" p={inv.customer} />
        </div>

        <dl className="tabular grid grid-cols-2 gap-x-4 gap-y-2 border-t border-subtle py-4 sm:grid-cols-4">
          <div><dt className="text-muted">Dátum vystavenia</dt><dd>{dateLabel(inv.issue_date)}</dd></div>
          <div><dt className="text-muted">Dátum dodania</dt><dd>{dateLabel(inv.taxable_date)}</dd></div>
          {!isCredit && <div><dt className="text-muted">Splatnosť</dt><dd>{dateLabel(inv.due_date)}</dd></div>}
          <div><dt className="text-muted">Variabilný symbol</dt><dd>{inv.var_symbol ?? '–'}</dd></div>
        </dl>

        <div className="overflow-x-auto">
          <table className="tabular w-full min-w-[34rem] text-left print:min-w-0">
            <caption className="sr-only">Položky dokladu</caption>
            <thead className="text-muted">
              <tr>
                <th scope="col" className="py-2 pr-3 font-medium">Popis</th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">Množstvo</th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">{vatPayer ? 'Cena bez DPH' : 'Cena'}</th>
                {vatPayer && <th scope="col" className="py-2 pr-3 text-right font-medium">DPH</th>}
                <th scope="col" className="py-2 text-right font-medium">{vatPayer ? 'Spolu bez DPH' : 'Spolu'}</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.pos} className="border-t border-subtle align-top">
                  <td className="py-2 pr-3">{l.description}</td>
                  <td className="py-2 pr-3 text-right">{Number(l.qty)}</td>
                  <td className="py-2 pr-3 text-right whitespace-nowrap">{money(l.unit_net)}</td>
                  {vatPayer && <td className="py-2 pr-3 text-right">{Number(l.vat_rate)} %</td>}
                  <td className="py-2 text-right whitespace-nowrap">{sign}{money(l.line_net)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <dl className="tabular mt-4 ml-auto grid max-w-sm grid-cols-2 gap-x-4 gap-y-1 border-t-2 border-green-950 pt-3 text-right">
          {vatPayer && <><dt className="text-left text-muted">Základ dane</dt><dd>{sign}{money(inv.net)}</dd>
          <dt className="text-left text-muted">DPH {Number(inv.vat_rate)} %</dt><dd>{sign}{money(inv.vat)}</dd></>}
          <dt className="text-left text-xl font-semibold">{isCredit ? 'Dobropis spolu' : 'Na úhradu'}</dt><dd className="text-xl font-semibold">{sign}{money(inv.gross)}</dd>
        </dl>

        {!isCredit && (
          <div className="mt-4 border-t border-subtle pt-4">
            <p className="font-medium">Platobné údaje</p>
            <p>IBAN: {formatIban(inv.supplier.iban)}{inv.supplier.bic ? `, BIC: ${inv.supplier.bic}` : ''}{inv.supplier.bank_name ? ` (${inv.supplier.bank_name})` : ''}</p>
            <p>Variabilný symbol: {inv.var_symbol ?? '–'}, suma {money(inv.gross)}, splatnosť {dateLabel(inv.due_date)}.</p>
          </div>
        )}
        {!vatPayer && <p className="mt-3 text-muted">Dodávateľ nie je platiteľom DPH.</p>}
        {inv.note && <p className="mt-2 text-muted">Poznámka: {inv.note}</p>}
      </article>

      <section aria-labelledby="dobropis-nadpis" id="dobropis" className="no-print mt-6 rounded-2xl border border-subtle bg-white p-4 shadow-card">
        <h2 id="dobropis-nadpis" className="text-xl font-semibold">Dobropis</h2>
        {creditNotes.length > 0 && (
          <ul className="mt-2">
            {creditNotes.map((c) => <li key={c.id}><Link href={`/crm/faktury/${c.id}/`} className="font-semibold text-green-700 underline-offset-4 hover:underline">{c.number}</Link> <span className="text-muted">({money(c.net)} bez DPH)</span></li>)}
          </ul>
        )}
        {inv.kind === 'dobropis' ? (
          <p className="mt-1 text-muted">Toto je dobropis. Opravu už vystaveného dokladu rieši ďalší dobropis k pôvodnej faktúre.</p>
        ) : hasPending ? (
          <p className="mt-1 text-muted">Žiadosť o dobropis čaká na schválenie. <Link href="/crm/dobropisy/" className="font-semibold text-green-700 underline-offset-4 hover:underline">Dobropisy</Link></p>
        ) : canRequestCredit ? (
          <form action={requestCredit} className="mt-3 grid gap-3 sm:grid-cols-[2fr_1fr_auto] sm:items-end">
            <input type="hidden" name="id" value={inv.id} />
            <label htmlFor="c-reason" className="block"><span className="mb-1 block font-medium">Dôvod</span><input id="c-reason" name="reason" required minLength={5} maxLength={500} className={inputStyles} /></label>
            <label htmlFor="c-amount" className="block"><span className="mb-1 block font-medium">Suma bez DPH (€) <span className="font-normal text-muted">(prázdne = celý zostatok {money(creditLeft)})</span></span><input id="c-amount" name="amount" inputMode="decimal" className={inputStyles} /></label>
            <Button type="submit">Požiadať o dobropis</Button>
          </form>
        ) : (
          <p className="mt-1 text-muted">{me.role === 'finance' ? 'Žiadosť o dobropis podáva maklér alebo admin.' : 'K tejto faktúre sa už dobropis vystaviť nedá (zostatok je 0).'}</p>
        )}
      </section>
    </>
  );
}
