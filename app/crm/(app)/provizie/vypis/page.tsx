import type { Metadata } from 'next';
import { fetchAll } from '@/lib/crm/fetch-all';
import Link from '@/components/crm-link';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { requireStaff } from '@/lib/crm/session';
import { Empty, Flash, PageTitle, eur, one } from '@/components/crm-ui';
import { PrintButton } from '@/components/print-button';
import { Button } from '@/components/ui/button';
import { inputStyles } from '@/components/ui/field';
import { COMMISSION_STATUS_LABEL, pctLabel, type CommissionRow } from '@/lib/crm/commission';
import { buildStatement, parsePeriod, periodKey, periodLabel, shiftPeriod, type Period } from '@/lib/crm/statement';

export const metadata: Metadata = { title: 'Výpis provízií' };
export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const day = (iso: string | null | undefined) =>
  iso ? new Intl.DateTimeFormat('sk-SK', { dateStyle: 'medium', timeZone: 'Europe/Bratislava' }).format(new Date(iso)) : '–';
const eur2 = (n: number | null | undefined) =>
  n == null ? '–' : new Intl.NumberFormat('sk-SK', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n));

interface MandateRef { title: string; address: string | null }
type Row = CommissionRow & { mandate: MandateRef | MandateRef[] | null };

const href = (p: Period, broker: string | null) =>
  `/crm/provizie/vypis/?${new URLSearchParams({ obdobie: periodKey(p), ...(broker ? { makler: broker } : {}) }).toString()}`;

export default async function CommissionStatement({ searchParams }: { searchParams: Promise<{ obdobie?: string; makler?: string }> }) {
  const sp = await searchParams;
  const { supa, me } = await requireStaff('broker', 'admin');
  const isAdmin = me.role === 'admin';
  const period = parsePeriod(sp.obdobie);

  const { data: staffData } = isAdmin
    ? await supa.from('staff').select('id, full_name, role').in('role', ['broker', 'admin']).order('full_name').limit(500)
    : { data: null };
  const brokers = (staffData ?? []) as { id: string; full_name: string }[];
  const brokerId = isAdmin ? (sp.makler && UUID.test(sp.makler) ? sp.makler : null) : me.id;
  const brokerName = isAdmin ? brokers.find((b) => b.id === brokerId)?.full_name ?? null : me.fullName;

  const { data, error } = brokerId
    ? await fetchAll(() => supa
        .from('deal_commissions')
        .select('mandate_id, broker_id, closed_at, sale_price, gross, gci_12m, share, broker_amount, company_amount, status, paid_at, note, mandate:mandates(title, address)')
        .eq('broker_id', brokerId)
        .order('closed_at')
        .order('mandate_id'))
    : { data: null, error: null };
  const { rows, totals } = buildStatement((data ?? []) as unknown as Row[], period);
  const yearPeriod: Period = { kind: 'year', year: period.year };
  const monthPeriod: Period = period.kind === 'month' ? period : { kind: 'month', year: period.year, month: 1 };

  return (
    <>
      <div className="no-print">
        <Link href="/crm/provizie/" className="mb-3 inline-flex min-h-11 items-center gap-1 font-semibold text-green-700 underline-offset-4 hover:underline">
          <ChevronLeft aria-hidden className="size-4" /> Provízie
        </Link>
      </div>
      <PageTitle lead={isAdmin ? 'Výpis pre makléra za mesiac alebo rok. Vytlačte ho alebo uložte ako PDF.' : 'Vaše provízie za mesiac alebo rok. Vytlačte ho alebo uložte ako PDF.'}>
        Výpis provízií
      </PageTitle>
      <Flash error={error ? 'Výpis sa nepodarilo načítať.' : undefined} />

      <form method="get" className="mb-6 flex flex-wrap items-end gap-3 no-print">
        {isAdmin && (
          <label htmlFor="v-makler" className="block">
            <span className="mb-1 block font-medium">Maklér</span>
            <select id="v-makler" name="makler" defaultValue={brokerId ?? ''} className={inputStyles} required>
              <option value="" disabled>Vyberte makléra</option>
              {brokers.map((b) => <option key={b.id} value={b.id}>{b.full_name}</option>)}
            </select>
          </label>
        )}
        <label htmlFor="v-obdobie" className="block">
          <span className="mb-1 block font-medium">Obdobie <span className="font-normal text-muted">(mesiac 2026-11 alebo rok 2026)</span></span>
          <input id="v-obdobie" name="obdobie" defaultValue={periodKey(period)} pattern="\d{4}(-\d{2})?" inputMode="numeric" className={inputStyles} />
        </label>
        <Button type="submit" variant="secondary">Zobraziť</Button>
        {brokerId && <PrintButton>Tlačiť alebo uložiť PDF</PrintButton>}
      </form>

      {!brokerId ? (
        <Empty>Vyberte makléra, pre ktorého chcete výpis.</Empty>
      ) : (
        <article aria-labelledby="vypis-nadpis" className="rounded-2xl border border-subtle bg-white p-5 shadow-card print:border-0 print:p-0 print:shadow-none">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-subtle pb-4">
            <div>
              <p className="font-display text-xl font-extrabold tracking-[0.06em]">ROZIA</p>
              <h2 id="vypis-nadpis" className="mt-1 text-xl font-semibold">Výpis provízií – {periodLabel(period)}</h2>
              <p className="text-muted">Maklér: <strong className="text-green-950">{brokerName ?? 'Maklér'}</strong></p>
            </div>
            <nav aria-label="Iné obdobie" className="flex items-center gap-1 no-print">
              <Link href={href(shiftPeriod(period, -1), isAdmin ? brokerId : null)} className="inline-flex size-11 items-center justify-center rounded-lg hover:bg-surface" aria-label="Predchádzajúce obdobie">
                <ChevronLeft aria-hidden className="size-5" />
              </Link>
              <Link href={href(period.kind === 'month' ? yearPeriod : monthPeriod, isAdmin ? brokerId : null)} className="inline-flex min-h-11 items-center px-2 font-semibold text-green-700 underline-offset-4 hover:underline">
                {period.kind === 'month' ? 'Celý rok' : 'Po mesiacoch'}
              </Link>
              <Link href={href(shiftPeriod(period, 1), isAdmin ? brokerId : null)} className="inline-flex size-11 items-center justify-center rounded-lg hover:bg-surface" aria-label="Nasledujúce obdobie">
                <ChevronRight aria-hidden className="size-5" />
              </Link>
            </nav>
            <p className="hidden text-muted print:block">Vytlačené {day(new Date().toISOString())}</p>
          </div>

          {rows.length === 0 ? (
            <p className="py-8 text-center text-muted">V tomto období nie je zaúčtovaná žiadna provízia.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="tabular mt-4 w-full min-w-[44rem] text-left print:min-w-0">
                <caption className="sr-only">Provízie za {periodLabel(period)}</caption>
                <thead className="text-muted">
                  <tr>
                    <th scope="col" className="py-2 pr-3 font-medium">Uzavreté</th>
                    <th scope="col" className="py-2 pr-3 font-medium">Nehnuteľnosť</th>
                    <th scope="col" className="py-2 pr-3 text-right font-medium">Provízia bez DPH</th>
                    <th scope="col" className="py-2 pr-3 text-right font-medium">Podiel</th>
                    <th scope="col" className="py-2 pr-3 text-right font-medium">Výplata</th>
                    <th scope="col" className="py-2 font-medium">Stav</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const m = one(r.mandate);
                    return (
                      <tr key={r.mandate_id} className="border-t border-subtle align-top">
                        <td className="py-2 pr-3 whitespace-nowrap">{day(r.closed_at)}</td>
                        <td className="py-2 pr-3">
                          <span className="font-medium">{m?.title ?? 'Nábor'}</span>
                          {m?.address && <span className="block text-muted">{m.address}</span>}
                          {r.sale_price != null && <span className="block text-muted">Predajná cena {eur(r.sale_price)}</span>}
                        </td>
                        <td className="py-2 pr-3 text-right whitespace-nowrap">{eur2(r.gross)}</td>
                        <td className="py-2 pr-3 text-right whitespace-nowrap">{pctLabel(Number(r.share))}</td>
                        <td className="py-2 pr-3 text-right font-semibold whitespace-nowrap">{eur2(r.broker_amount)}</td>
                        <td className="py-2 whitespace-nowrap">{COMMISSION_STATUS_LABEL[r.status]}{r.status === 'vyplatena' ? ` ${day(r.paid_at)}` : ''}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-green-950 font-semibold">
                    <th scope="row" colSpan={2} className="py-2 pr-3">Spolu ({totals.count})</th>
                    <td className="py-2 pr-3 text-right whitespace-nowrap">{eur2(totals.gross)}</td>
                    <td className="py-2 pr-3" />
                    <td className="py-2 pr-3 text-right whitespace-nowrap">{eur2(totals.broker)}</td>
                    <td className="py-2" />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}

          <dl className="tabular mt-4 grid gap-3 border-t border-subtle pt-4 sm:grid-cols-3">
            <div><dt className="text-muted">Výplata spolu</dt><dd className="text-xl font-semibold">{eur2(totals.broker)}</dd></div>
            <div><dt className="text-muted">Z toho vyplatené</dt><dd className="text-xl font-semibold">{eur2(totals.paid)}</dd></div>
            <div><dt className="text-muted">Na vyplatenie</dt><dd className="text-xl font-semibold">{eur2(totals.unpaid)}</dd></div>
          </dl>
          <p className="mt-4 text-muted">
            Provízie sú zaradené podľa dátumu uzavretia obchodu. Podiel makléra sa určil podľa jeho kariérnej úrovne v čase uzavretia.
            Sumy sú bez DPH, poplatok za platformu sa tu neodpočítava.
          </p>
        </article>
      )}
    </>
  );
}
