import type { Metadata } from 'next';
import Link from '@/components/crm-link';
import { Download, Search } from 'lucide-react';
import { requireStaff } from '@/lib/crm/session';
import { PageTitle, eur } from '@/components/crm-ui';
import { inputStyles } from '@/components/ui/field';
import { PAGE_SIZES, filterTransactions, loadTransactions, parseTransactionFilters, transactionsHref } from '@/lib/crm/transactions';
import { pctLabel } from '@/lib/crm/commission';

export const metadata: Metadata = { title: 'Transakcie' };
export const dynamic = 'force-dynamic';

const day = (iso: string | null) => (iso ? new Intl.DateTimeFormat('sk-SK', { dateStyle: 'medium', timeZone: 'Europe/Bratislava' }).format(new Date(iso)) : '–');
const eur2 = (n: number | null) => (n == null ? '–' : new Intl.NumberFormat('sk-SK', { style: 'currency', currency: 'EUR' }).format(n));

export default async function Transactions({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const f = parseTransactionFilters(await searchParams);
  const { supa, me } = await requireStaff('broker', 'admin');
  const [{ rows: all, error }, { data: branchData }] = await Promise.all([
    loadTransactions(supa),
    supa.from('branches').select('id, name').order('name').limit(200),
  ]);
  const rows = filterTransactions(all, f);
  // Maklér, ktorého obchody vidím (admin a manažér všetky, maklér len seba): ponuka filtra Maklér má len skutočných.
  const staff = new Map(all.map((r) => [r.brokerId, r.brokerName]));
  const seesAll = me.role === 'admin' || staff.size > 1;
  const branches = (branchData ?? []) as { id: string; name: string }[];
  const branchName = new Map(branches.map((b) => [b.id, b.name]));
  const pages = Math.max(1, Math.ceil(rows.length / f.n));
  const page = Math.min(f.p, pages);
  const shown = rows.slice((page - 1) * f.n, page * f.n);
  const exportHref = transactionsHref(f, { n: 10, p: 1 }, '/crm/transakcie/csv/');
  const th = 'px-3 py-3 text-left text-base font-semibold uppercase text-muted';

  return (
    <>
      <PageTitle lead="Uzavreté obchody a ich provízia. Vidíte vlastné obchody, manažér a admin všetky. Sumy zapisuje admin v Províziách, tu sa len zobrazujú.">Transakcie</PageTitle>
      {error && <p role="alert" className="mb-4 text-danger">Transakcie sa nepodarilo načítať.</p>}

      <form method="get" action="/crm/transakcie/" role="search" className="rounded-2xl border border-subtle bg-white p-5 shadow-card">
        <h2 className="mb-3 text-xl font-semibold">Filter záznamov</h2>
        <div className="grid gap-3 md:grid-cols-3">
          <label className="block"><span className="sr-only">Typ transakcie</span>
            <select name="typ" defaultValue={f.typ} className={inputStyles}>
              <option value="">Typ transakcie</option><option value="predaj">Predaj</option><option value="prenajom">Prenájom</option>
            </select></label>
          {seesAll && (
            <label className="block"><span className="sr-only">Maklér</span>
              <select name="makler" defaultValue={f.makler} className={inputStyles}>
                <option value="">Maklér</option>
                {[...staff].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select></label>
          )}
          <label className="block"><span className="sr-only">Pobočka</span>
            <select name="pobocka" defaultValue={f.pobocka} className={inputStyles}>
              <option value="">Pobočka</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select></label>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <label className="block"><span className="sr-only">Počet záznamov</span>
            <select name="n" defaultValue={String(f.n)} className={`${inputStyles} !w-24`}>{PAGE_SIZES.map((s) => <option key={s} value={s}>{s}</option>)}</select></label>
          <label className="relative w-full sm:w-72">
            <span className="sr-only">Hľadať transakciu</span>
            <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-muted" />
            <input name="q" defaultValue={f.q} placeholder="Hľadať transakciu" className={`${inputStyles} pl-10`} />
          </label>
          <button type="submit" className="min-h-11 rounded-xl border-2 border-green-950 bg-white px-4 font-semibold hover:bg-green-50">Použiť</button>
          <Link prefetch={false} href={exportHref} className="ml-auto inline-flex min-h-11 items-center gap-2 rounded-xl border border-control bg-white px-4 font-medium hover:bg-green-50">
            <Download aria-hidden className="size-5" /> Export
          </Link>
        </div>
      </form>

      <div className="scroll-hint mt-4 overflow-x-auto rounded-2xl border border-subtle bg-white shadow-card">
        <table className="tabular cards-sm w-full md:min-w-[48rem] text-left">
          <thead className="border-b border-subtle">
            <tr>
              <th scope="col" className={th}>Typ transakcie</th>
              <th scope="col" className={th}>Nehnuteľnosť</th>
              <th scope="col" className={th}>Maklér</th>
              <th scope="col" className={th}>Pobočka</th>
              <th scope="col" className={th}>Brutto odmena</th>
              <th scope="col" className={th}>Koeficient RM</th>
              <th scope="col" className={th}>Netto odmena</th>
              <th scope="col" className={th}>Predaj</th>
              <th scope="col" className={th}>Ukončenie predaja</th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <tr><td colSpan={9} className="px-4 py-6 text-center text-muted">Nie sú k dispozícii žiadne dáta.</td></tr>
            ) : shown.map((r) => (
              <tr key={r.id} className="border-t border-subtle">
                <td data-label="Typ transakcie" className="px-3 py-3">{r.typ}</td>
                <td data-label="Nehnuteľnosť" className="px-3 py-3"><Link href={`/crm/nabory/${r.id}/`} className="font-semibold underline-offset-4 hover:underline">{r.title}</Link></td>
                <td data-label="Maklér" className="px-3 py-3">{r.brokerName}</td>
                <td data-label="Pobočka" className="px-3 py-3">{r.branchId ? branchName.get(r.branchId) ?? '–' : '–'}</td>
                <td data-label="Brutto odmena" className="px-3 py-3">{eur2(r.gross)}</td>
                <td data-label="Koeficient RM" className="px-3 py-3">{r.share == null ? <span className="text-muted">čaká na zaúčtovanie</span> : pctLabel(r.share)}</td>
                <td data-label="Netto odmena" className="px-3 py-3 font-semibold">{eur2(r.net)}</td>
                <td data-label="Predaj" className="px-3 py-3">{eur(r.salePrice)}</td>
                <td data-label="Ukončenie predaja" className="px-3 py-3">{day(r.closedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-subtle px-3 py-3 text-muted">
          <span>Záznamy {rows.length === 0 ? 0 : (page - 1) * f.n + 1} až {Math.min(page * f.n, rows.length)} z celkom {rows.length}</span>
          <span className="flex gap-2">
            {page > 1 ? <Link href={transactionsHref(f, { p: page - 1 })} className="inline-flex min-h-11 items-center rounded-xl border border-control px-4 font-medium text-green-950">Predchádzajúca</Link> : null}
            {page < pages ? <Link href={transactionsHref(f, { p: page + 1 })} className="inline-flex min-h-11 items-center rounded-xl border border-control px-4 font-medium text-green-950">Ďalšia</Link> : null}
          </span>
        </div>
      </div>
    </>
  );
}
