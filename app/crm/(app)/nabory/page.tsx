import type { Metadata } from 'next';
import Link from '@/components/crm-link';
import { ViewTransition } from 'react';
import { NAV_SLIDE } from '@/lib/crm/motion';
import { Building2, Download, Pencil, Search, ScanSearch } from 'lucide-react';
import { requireStaff } from '@/lib/crm/session';
import { TONE, TRANSACTION_TONE } from '@/lib/crm/tone';
import { Flash, PageTitle, StatusBadge, dateTime, eur } from '@/components/crm-ui';
import { inputStyles } from '@/components/ui/field';
import { STATUS_TABS, MANDATE_PAGE_SIZES, filterHref, parseFilters } from '@/lib/crm/listing';
import { loadMandateList } from '@/lib/crm/mandate-list';
import { caseLabel } from '@/lib/crm/case';
import { propertyTypeLabel, transactionLabel } from '@/lib/crm/mandate';
import { signedUrls } from '@/lib/crm/service';
import { AD_BUCKET } from '@/lib/crm/ads';

export const metadata: Metadata = { title: 'Nehnuteľnosti' };
export const dynamic = 'force-dynamic';

const eur2 = (n: number | null) => (n == null ? '–' : new Intl.NumberFormat('sk-SK', { style: 'currency', currency: 'EUR' }).format(n));

export default async function Mandates({ searchParams }: { searchParams: Promise<{ ok?: string; chyba?: string; stav?: string; q?: string; moje?: string; makler?: string; pobocka?: string; n?: string; p?: string }> }) {
  const sp = await searchParams;
  const f = parseFilters(sp);
  const { supa, me } = await requireStaff('broker', 'admin');
  const isAdmin = me.role === 'admin';

  const [{ rows, total, error }, { data: staffData }, { data: branchData }] = await Promise.all([
    loadMandateList(supa, f, me.id),
    supa.from('staff').select('id, full_name').order('full_name').limit(500),
    supa.from('branches').select('id, name').order('name').limit(200),
  ]);
  const staff = new Map(((staffData ?? []) as { id: string; full_name: string }[]).map((s) => [s.id, s.full_name]));
  const branches = (branchData ?? []) as { id: string; name: string }[];
  const branchName = new Map(branches.map((b) => [b.id, b.name]));
  const thumbs = await signedUrls(AD_BUCKET, rows.flatMap((r) => (r.photoPath ? [r.photoPath] : [])));
  const pages = Math.max(1, Math.ceil(total / f.n));
  const page = Math.min(f.p, pages);
  const th = 'whitespace-nowrap px-2 py-3 text-left text-base font-semibold uppercase text-muted';
  const icon = 'grid size-11 place-items-center rounded-full text-green-950 hover:bg-green-50';

  return (
    <ViewTransition {...NAV_SLIDE}>
    <div>
      <PageTitle lead={isAdmin ? 'Všetky nehnuteľnosti kancelárie.' : 'Vaše nehnuteľnosti od podpisu po odovzdanie.'}>Nehnuteľnosti</PageTitle>
      <p className="mb-3"><Link href="/crm/nabory/bez-majitela/" className="inline-flex min-h-11 items-center rounded-xl border border-control bg-white px-4 font-medium hover:bg-green-50">Nehnuteľnosti bez majiteľa</Link></p>
      <Flash ok={sp.ok} error={sp.chyba ?? (error ? 'Nehnuteľnosti sa nepodarilo načítať.' : undefined)} />

      <form method="get" action="/crm/nabory/" role="search" className="rounded-2xl border border-subtle bg-white p-5 shadow-card">
        <h2 className="mb-3 text-xl font-semibold">Filter záznamov</h2>
        <div className="grid gap-3 md:grid-cols-3">
          <label className="block"><span className="sr-only">Stav</span>
            <select name="stav" defaultValue={f.stav} className={inputStyles}>
              {STATUS_TABS.map((t) => <option key={t.value} value={t.value}>{t.value === 'vsetky' ? 'Stav' : t.label}</option>)}
            </select></label>
          {isAdmin && (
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
            <select name="n" defaultValue={String(f.n)} className={`${inputStyles} !w-24`}>{MANDATE_PAGE_SIZES.map((s) => <option key={s} value={s}>{s}</option>)}</select></label>
          <label className="relative w-full sm:w-72">
            <span className="sr-only">Hľadať nehnuteľnosť</span>
            <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-muted" />
            <input name="q" defaultValue={f.q} placeholder="Hľadať nehnuteľnosť" className={`${inputStyles} pl-10`} />
          </label>
          <button type="submit" className="min-h-11 rounded-xl border-2 border-green-950 bg-white px-4 font-semibold hover:bg-green-50">Použiť</button>
          <Link prefetch={false} href={filterHref(f, { n: 10, p: 1 }, '/crm/nabory/csv/')} className="ml-auto inline-flex min-h-11 items-center gap-2 rounded-xl border border-control bg-white px-4 font-medium hover:bg-green-50">
            <Download aria-hidden className="size-5" /> Export
          </Link>
        </div>
      </form>

      <div className="scroll-hint mt-4 overflow-x-auto rounded-2xl border border-subtle bg-white shadow-card">
        <table className="tabular cards-sm w-full md:min-w-[60rem] text-left">
          <thead className="border-b border-subtle">
            <tr>
              <th scope="col" className={th}>Foto</th><th scope="col" className={th}>Názov / typ / cena</th><th scope="col" className={th}>Stav</th>
              <th scope="col" className={th}>Lokalita</th><th scope="col" className={th}>Maklér</th><th scope="col" className={th}>Pobočka</th>
              <th scope="col" className={th + " !whitespace-normal"}>Brutto odmena</th><th scope="col" className={th + " !whitespace-normal min-w-[8rem]"}>Dátum vytvorenia / aktualizácie</th><th scope="col" className={th}>Akcie</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={9} className="px-4 py-6 text-center text-muted">
                {f.q || f.stav !== 'vsetky' || f.makler || f.pobocka || f.mine
                  ? <>Pre tento filter nič nemáme. <Link className="text-green-700 underline" href="/crm/nabory/">Zrušiť filter</Link></>
                  : 'Zatiaľ žiadne nehnuteľnosti. Vytvorte novú tlačidlom Nový nábor nehnuteľnosti alebo z prideleného ocenenia.'}
              </td></tr>
            ) : rows.map((r) => {
              const thumb = r.photoPath ? thumbs.get(r.photoPath) : undefined;
              return (
                <tr key={r.id} className="border-t border-subtle align-middle">
                  <td data-label="" className="px-2 py-3">
                    <Link href={`/crm/nabory/${r.id}/`} aria-label={`Detail: ${r.title}`} className="relative block h-16 w-24 overflow-hidden rounded-lg bg-green-50">
                      {thumb
                        // eslint-disable-next-line @next/next/no-img-element
                        ? <img src={thumb} alt="" loading="lazy" className="size-full object-cover" />
                        : <span className="grid size-full place-items-center text-green-700"><Building2 aria-hidden className="size-8" /></span>}
                      <span className="absolute left-1.5 top-1.5 rounded bg-[#ffe6ec] px-1.5 text-base font-semibold text-[#9f1239]">{caseLabel(r.caseNo)}</span>
                    </Link>
                  </td>
                  <td data-label="" className="min-w-[11rem] px-2 py-3">
                    <Link href={`/crm/nabory/${r.id}/`} transitionTypes={['nav-forward']} className="font-semibold underline-offset-4 hover:underline">{r.title}</Link>
                    <span className="block text-muted">{propertyTypeLabel(r.propertyType)}</span>
                    <span className="block">{eur(r.askingPrice)}</span>
                    <span className={`mt-1 inline-block rounded-md px-2 text-base font-semibold ring-1 ring-inset ${TONE[TRANSACTION_TONE[r.transaction] ?? 'slate'].badge}`}>{transactionLabel(r.transaction)}</span>
                  </td>
                  <td data-label="Stav" className="px-2 py-3"><StatusBadge status={r.status} /></td>
                  <td data-label="Lokalita" className="px-2 py-3">{r.address || '–'}</td>
                  <td data-label="Maklér" className="px-2 py-3">{staff.get(r.brokerId) ?? (r.brokerId === me.id ? me.fullName : '–')}</td>
                  <td data-label="Pobočka" className="px-2 py-3">{r.branchId ? branchName.get(r.branchId) ?? '–' : '–'}</td>
                  <td data-label="Brutto odmena" className="whitespace-nowrap px-2 py-3">{eur2(r.gross)}</td>
                  <td data-label="Vytvorené / aktualizované" className="px-2 py-3"><span className="block">{dateTime(r.createdAt)}</span><span className="block text-muted">{dateTime(r.updatedAt)}</span></td>
                  <td data-label="Akcie" className="whitespace-nowrap px-2 py-3">
                    <span className="flex">
                      <Link href={`/crm/nabory/${r.id}/?zalozka=detail`} aria-label={`Detail nehnuteľnosti: ${r.title}`} title="Detail nehnuteľnosti" className={icon}><ScanSearch aria-hidden className="size-5" /></Link>
                      <Link href={`/crm/nabory/${r.id}/`} aria-label={`Upraviť: ${r.title}`} title="Upraviť" className={icon}><Pencil aria-hidden className="size-5" /></Link>
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-subtle px-4 py-3 text-muted">
          <span>Záznamy {total === 0 ? 0 : (page - 1) * f.n + 1} až {Math.min(page * f.n, total)} z celkom {total}</span>
          <span className="flex gap-2">
            {page > 1 && <Link href={filterHref(f, { p: page - 1 })} className="inline-flex min-h-11 items-center rounded-xl border border-control px-4 font-medium text-green-950">Predchádzajúca</Link>}
            {page < pages && <Link href={filterHref(f, { p: page + 1 })} className="inline-flex min-h-11 items-center rounded-xl border border-control px-4 font-medium text-green-950">Ďalšia</Link>}
          </span>
        </div>
      </div>
    </div>
    </ViewTransition>
  );
}
