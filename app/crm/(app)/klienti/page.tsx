import type { Metadata } from 'next';
import Link from '@/components/crm-link';
import { Download, Plus, Search } from 'lucide-react';
import { requireStaff } from '@/lib/crm/session';
import { Flash, PageTitle } from '@/components/crm-ui';
import { inputStyles } from '@/components/ui/field';
import { CLIENT_PAGE_SIZES, CLIENT_VIEWS, clientDisplayName, clientSource, clientsHref, loadClients, parseClientFilters } from '@/lib/crm/clients';

export const metadata: Metadata = { title: 'Klienti' };
export const dynamic = 'force-dynamic';

export default async function Clients({ searchParams }: { searchParams: Promise<{ q?: string; zobrazenie?: string; n?: string; p?: string; chyba?: string; ok?: string }> }) {
  const sp = await searchParams;
  const { supa, me } = await requireStaff('broker', 'admin');
  const isAdmin = me.role === 'admin';
  const f0 = parseClientFilters(sp, isAdmin);
  const from = (f0.p - 1) * f0.n;
  const [{ rows, total, error }, { count: unassigned }, { data: staffData }] = await Promise.all([
    loadClients(supa, f0, me.id, { from, to: from + f0.n - 1 }),
    isAdmin ? supa.from('clients').select('id', { count: 'exact', head: true }).is('owner_id', null).is('anonymized_at', null) : Promise.resolve({ count: 0 }),
    isAdmin ? supa.from('staff').select('id, full_name').limit(500) : Promise.resolve({ data: null }),
  ]);
  const pages = Math.max(1, Math.ceil(total / f0.n));
  const f = { ...f0, p: Math.min(f0.p, pages) };
  const names = new Map(((staffData ?? []) as { id: string; full_name: string }[]).map((s) => [s.id, s.full_name]));
  const th = 'px-3 py-3 text-left text-base font-semibold uppercase text-muted';
  const act = 'inline-flex min-h-11 items-center px-2 font-medium text-green-700 underline-offset-4 hover:text-green-950 hover:underline';

  return (
    <>
      <PageTitle lead={isAdmin ? 'Všetci klienti kancelárie. Nepridelených klientov (napr. z importu) pridelíte makléra v detaile.' : 'Vaši klienti. Detail ukáže kontakt, nábory a poznámky.'}>Klienti</PageTitle>
      <p className="mb-4 flex flex-wrap gap-2">
        <Link href="/crm/klienti/novy/?vrat=klient" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-green-950 px-4 font-semibold text-white hover:bg-green-900"><Plus aria-hidden className="size-5" /> Pridať klienta</Link>
        <Link href="/crm/klienti/import/" className="inline-flex min-h-11 items-center rounded-xl border-2 border-green-950 bg-white px-4 font-semibold hover:bg-green-50">Importovať z CSV</Link>
      </p>
      <Flash ok={sp.ok} error={sp.chyba ?? (error ? 'Klientov sa nepodarilo načítať.' : undefined)} />

      {isAdmin && (
        <nav aria-label="Zobrazenie klientov" className="mb-4">
          <ul className="flex w-max gap-1 rounded-xl bg-white p-1 shadow-card ring-1 ring-subtle">
            {CLIENT_VIEWS.map((v) => (
              <li key={v.value}>
                <Link href={clientsHref(f, { view: v.value, p: 1 })} aria-current={f.view === v.value ? 'page' : undefined}
                  className={'inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-base font-medium ' + (f.view === v.value ? 'bg-green-950 text-white' : 'text-green-950 hover:bg-green-50')}>
                  {v.label}
                  {v.value === 'nepridelenia' && <span className={'tabular rounded-full px-1.5 text-base ' + (f.view === v.value ? 'bg-white/15' : 'bg-surface text-muted')}>{unassigned ?? 0}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}

      <form method="get" action="/crm/klienti/" className="mb-4 flex flex-wrap items-center gap-2" role="search">
        {f.view !== 'vsetci' && <input type="hidden" name="zobrazenie" value={f.view} />}
        <label className="block"><span className="sr-only">Počet záznamov</span>
          <select name="n" defaultValue={String(f.n)} className={`${inputStyles} !w-24`}>{CLIENT_PAGE_SIZES.map((s) => <option key={s} value={s}>{s}</option>)}</select></label>
        <label className="relative w-full sm:w-80">
          <span className="sr-only">Hľadať meno, telefón alebo e-mail</span>
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-muted" />
          <input name="q" defaultValue={f.q} placeholder="Hľadať meno, telefón, e-mail…" className={`${inputStyles} pl-10`} />
        </label>
        <button type="submit" className="min-h-11 rounded-xl border-2 border-green-950 bg-white px-4 font-semibold hover:bg-green-50">Hľadať</button>
        <Link prefetch={false} href={clientsHref(f, { n: 10, p: 1 }, '/crm/klienti/csv/')} className="ml-auto inline-flex min-h-11 items-center gap-2 rounded-xl border border-control bg-white px-4 font-medium hover:bg-green-50">
          <Download aria-hidden className="size-5" /> Export
        </Link>
      </form>

      <div className="overflow-x-auto rounded-2xl border border-subtle bg-white shadow-card">
        <table className="tabular cards-sm w-full md:min-w-[48rem] text-left">
          <thead className="border-b border-subtle">
            <tr>
              <th scope="col" className={th}>Klient</th>
              <th scope="col" className={th}>Telefón</th>
              <th scope="col" className={th}>E-mail</th>
              {isAdmin && <th scope="col" className={th}>Maklér</th>}
              <th scope="col" className={th}>Nábory</th>
              <th scope="col" className={th}>Zdroj</th>
              <th scope="col" className={th}>Akcie</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={isAdmin ? 7 : 6} className="px-4 py-6 text-center text-muted">
                {f.q || f.view !== 'vsetci'
                  ? <>Pre tento filter nič nemáme. <Link className="text-green-700 underline" href="/crm/klienti/">Zrušiť filter</Link></>
                  : 'Zatiaľ nemáte žiadnych klientov. Vzniknú pri novom nábore alebo pridelenom ocenení.'}
              </td></tr>
            ) : rows.map((c) => (
              <tr key={c.id} className="border-t border-subtle">
                <td data-label="Klient" className="px-3 py-3"><Link href={`/crm/klienti/${c.id}/`} className="font-semibold underline-offset-4 hover:underline">{clientDisplayName(c)}</Link></td>
                <td data-label="Telefón" className="px-3 py-3">{c.phone ?? '–'}</td>
                <td data-label="E-mail" className="px-3 py-3">{c.email ?? '–'}</td>
                {isAdmin && <td data-label="Maklér" className={'px-3 py-3 ' + (c.owner_id ? '' : 'font-semibold text-warning')}>{c.owner_id ? names.get(c.owner_id) ?? 'Maklér' : 'Nepridelený'}</td>}
                <td data-label="Nábory" className="px-3 py-3">{c.mandates?.[0]?.count ?? 0}</td>
                <td data-label="Zdroj" className="px-3 py-3">{clientSource(c.source)}</td>
                <td data-label="Akcie" className="whitespace-nowrap px-1 py-1">
                  <Link href={`/crm/klienti/${c.id}/`} className={act}>Detail</Link>
                  <Link href={`/crm/klienti/${c.id}/upravit/`} className={act}>Upraviť</Link>
                  <Link href={`/crm/klienti/${c.id}/upravit/#odstranit`} className={act}>Odstrániť</Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-subtle px-3 py-3 text-muted">
          <span>Záznamy {total === 0 ? 0 : (f.p - 1) * f.n + 1} až {Math.min(f.p * f.n, total)} z celkom {total}</span>
          <span className="flex gap-2">
            {f.p > 1 ? <Link href={clientsHref(f, { p: f.p - 1 })} className="inline-flex min-h-11 items-center rounded-xl border border-control px-4 font-medium text-green-950">Predchádzajúca</Link> : null}
            {f.p < pages ? <Link href={clientsHref(f, { p: f.p + 1 })} className="inline-flex min-h-11 items-center rounded-xl border border-control px-4 font-medium text-green-950">Ďalšia</Link> : null}
          </span>
        </div>
      </div>
    </>
  );
}
