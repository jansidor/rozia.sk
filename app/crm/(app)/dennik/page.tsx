import type { Metadata } from 'next';
import Link from '@/components/crm-link';
import { ChevronLeft, ChevronRight, Download } from 'lucide-react';
import { requireStaff } from '@/lib/crm/session';
import { Empty, Flash, PageTitle, one } from '@/components/crm-ui';
import { Button } from '@/components/ui/button';
import { inputStyles } from '@/components/ui/field';
import { LEDGER_KIND_LABEL, ledgerTotals, signedEur } from '@/lib/crm/ledger';
import { loadLedger } from '@/lib/crm/ledger-load';
import { parsePeriod, periodKey, periodLabel, shiftPeriod, type Period } from '@/lib/crm/statement';

export const metadata: Metadata = { title: 'Denník pohybov' };
export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const date = (iso: string) => new Intl.DateTimeFormat('sk-SK', { dateStyle: 'medium', timeZone: 'Europe/Bratislava' }).format(new Date(iso));
const time = (iso: string) => new Intl.DateTimeFormat('sk-SK', { timeStyle: 'short', timeZone: 'Europe/Bratislava' }).format(new Date(iso));
const eur2 = (n: number) =>
  new Intl.NumberFormat('sk-SK', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);

const query = (p: Period, broker: string | null) => new URLSearchParams({ obdobie: periodKey(p), ...(broker ? { makler: broker } : {}) }).toString();

export default async function Ledger({ searchParams }: { searchParams: Promise<{ obdobie?: string; makler?: string }> }) {
  const sp = await searchParams;
  const { supa, me } = await requireStaff('broker', 'admin');
  const isAdmin = me.role === 'admin';
  const period = parsePeriod(sp.obdobie);
  const brokerId = isAdmin ? (sp.makler && UUID.test(sp.makler) ? sp.makler : null) : me.id;

  const [{ all, rows, error }, { data: staffData }] = await Promise.all([
    loadLedger(supa, period, brokerId),
    isAdmin ? supa.from('staff').select('id, full_name, role').order('full_name').limit(500) : Promise.resolve({ data: null }),
  ]);
  const staff = (staffData ?? []) as { id: string; full_name: string; role: string }[];
  const names = new Map(staff.map((s) => [s.id, s.full_name]));
  const inPeriodTotals = ledgerTotals(rows);
  const balance = ledgerTotals(all).balance;
  const other = (p: Period) => `/crm/dennik/?${query(p, isAdmin ? brokerId : null)}`;
  const togglePeriod: Period = period.kind === 'month' ? { kind: 'year', year: period.year } : { kind: 'month', year: period.year, month: 1 };

  return (
    <>
      <PageTitle
        lead={isAdmin
          ? 'Každá zmena provízií: zaúčtovanie, opravy, prepočty pásma, výplaty a storná. Denník sa nedá upraviť.'
          : 'Pohyby vašich provízií: zaúčtovanie, opravy, prepočty pásma a výplaty.'}
      >
        Denník pohybov
      </PageTitle>
      <Flash error={error ? 'Denník sa nepodarilo načítať.' : undefined} />

      <form method="get" className="mb-6 flex flex-wrap items-end gap-3">
        {isAdmin && (
          <label htmlFor="d-makler" className="block">
            <span className="mb-1 block font-medium">Maklér</span>
            <select id="d-makler" name="makler" defaultValue={brokerId ?? ''} className={inputStyles}>
              <option value="">Všetci</option>
              {staff.filter((s) => s.role !== 'finance').map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
            </select>
          </label>
        )}
        <label htmlFor="d-obdobie" className="block">
          <span className="mb-1 block font-medium">Obdobie <span className="font-normal text-muted">(2026-11 alebo 2026)</span></span>
          <input id="d-obdobie" name="obdobie" defaultValue={periodKey(period)} pattern="\d{4}(-\d{2})?" inputMode="numeric" className={inputStyles} />
        </label>
        <Button type="submit" variant="secondary">Zobraziť</Button>
        {isAdmin && (
          <a href={`/crm/dennik/csv/?${query(period, brokerId)}`} className="inline-flex min-h-11 items-center gap-2 px-2 font-semibold text-green-700 underline-offset-4 hover:underline">
            <Download aria-hidden className="size-4" /> Stiahnuť CSV
          </a>
        )}
      </form>

      <dl className="tabular mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-subtle bg-white p-4 shadow-card">
          <dt className="text-muted">Nárok makléra za obdobie</dt>
          <dd className="mt-1 text-2xl font-semibold">{signedEur(inPeriodTotals.broker)}</dd>
        </div>
        <div className="rounded-2xl border border-subtle bg-white p-4 shadow-card">
          <dt className="text-muted">Vyplatené za obdobie</dt>
          <dd className="mt-1 text-2xl font-semibold">{signedEur(inPeriodTotals.payout)}</dd>
        </div>
        {isAdmin && (
          <div className="rounded-2xl border border-subtle bg-white p-4 shadow-card">
            <dt className="text-muted">Podiel Rozie za obdobie</dt>
            <dd className="mt-1 text-2xl font-semibold">{signedEur(inPeriodTotals.company)}</dd>
          </div>
        )}
        <div className="rounded-2xl border border-subtle bg-white p-4 shadow-card">
          <dt className="text-muted">Zostatok na vyplatenie dnes</dt>
          <dd className="mt-1 text-2xl font-semibold">{eur2(balance)}</dd>
        </div>
      </dl>

      <section aria-labelledby="pohyby">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 id="pohyby" className="text-xl font-semibold">Pohyby – {periodLabel(period)}</h2>
          <nav aria-label="Iné obdobie" className="flex items-center gap-1">
            <Link href={other(shiftPeriod(period, -1))} className="inline-flex size-11 items-center justify-center rounded-lg hover:bg-white" aria-label="Predchádzajúce obdobie">
              <ChevronLeft aria-hidden className="size-5" />
            </Link>
            <Link href={other(togglePeriod)} className="inline-flex min-h-11 items-center px-2 font-semibold text-green-700 underline-offset-4 hover:underline">
              {period.kind === 'month' ? 'Celý rok' : 'Po mesiacoch'}
            </Link>
            <Link href={other(shiftPeriod(period, 1))} className="inline-flex size-11 items-center justify-center rounded-lg hover:bg-white" aria-label="Nasledujúce obdobie">
              <ChevronRight aria-hidden className="size-5" />
            </Link>
          </nav>
        </div>
        {rows.length === 0 ? (
          <Empty>V tomto období nie je žiadny pohyb.</Empty>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-subtle bg-white shadow-card">
            <table className={`tabular w-full text-left ${isAdmin ? 'min-w-[60rem]' : 'min-w-[44rem]'}`}>
              <thead className="text-muted">
                <tr>
                  <th scope="col" className="px-4 py-2 font-medium">Kedy</th>
                  <th scope="col" className="px-4 py-2 font-medium">Pohyb</th>
                  <th scope="col" className="px-4 py-2 font-medium">Nehnuteľnosť</th>
                  {isAdmin && <th scope="col" className="px-4 py-2 font-medium">Maklér</th>}
                  <th scope="col" className="px-4 py-2 text-right font-medium">Nárok makléra</th>
                  <th scope="col" className="px-4 py-2 text-right font-medium">Vyplatené</th>
                  {isAdmin && <th scope="col" className="px-4 py-2 text-right font-medium">Podiel Rozie</th>}
                  {isAdmin && <th scope="col" className="px-4 py-2 font-medium">Zapísal</th>}
                </tr>
              </thead>
              <tbody>
                {[...rows].reverse().map((r) => (
                  <tr key={r.id} className="border-t border-subtle align-top">
                    <td className="whitespace-nowrap px-4 py-2">{date(r.at)}<span className="block text-muted">{time(r.at)}</span></td>
                    <td className="px-4 py-2">
                      {LEDGER_KIND_LABEL[r.kind]}
                      {r.share != null && (r.kind === 'zauctovanie' || r.kind === 'prepocet') && <span className="block text-muted">podiel {Math.round(Number(r.share) * 100)} %</span>}
                      {r.note && <span className="block text-muted">{r.note}</span>}
                    </td>
                    <td className="px-4 py-2">
                      <Link href={`/crm/nabory/${r.mandate_id}/`} className="font-medium underline-offset-4 hover:underline">{one(r.mandate)?.title ?? 'Nábor'}</Link>
                    </td>
                    {isAdmin && <td className="px-4 py-2">{names.get(r.broker_id) ?? 'Maklér'}</td>}
                    <td className="whitespace-nowrap px-4 py-2 text-right">{signedEur(r.broker)}</td>
                    <td className="whitespace-nowrap px-4 py-2 text-right">{signedEur(r.payout)}</td>
                    {isAdmin && <td className="whitespace-nowrap px-4 py-2 text-right">{signedEur(r.company)}</td>}
                    {isAdmin && <td className="px-4 py-2 text-muted">{r.actor ? names.get(r.actor) ?? '–' : 'systém'}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <p className="mt-4 text-muted">
        Riadky sú zmeny, nie stav: zostatok na vyplatenie = súčet nároku makléra − súčet výplat. Prepočet pásma nastane, keď sa dodatočne zaúčtuje
        alebo zruší starší obchod toho istého makléra.
      </p>
    </>
  );
}
