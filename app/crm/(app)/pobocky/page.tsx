import type { Metadata } from 'next';
import Link from '@/components/crm-link';
import { Download, Pencil, Plus, Search } from 'lucide-react';
import { requireStaff } from '@/lib/crm/session';
import { Empty, Flash, PageTitle } from '@/components/crm-ui';
import { Button } from '@/components/ui/button';
import { inputStyles } from '@/components/ui/field';
import { TONE } from '@/lib/crm/tone';
import { saveBranch, setBranchActive } from '../../actions';
import { BRANCH_PAGE_SIZES, branchAddress, branchesHref, filterBranches, parseBranchFilters, type BranchRow } from '@/lib/crm/branches';

export const metadata: Metadata = { title: 'Pobočky' };
export const dynamic = 'force-dynamic';

const peopleLabel = (n: number) => `${n} ${n === 1 ? 'aktívny človek' : n >= 2 && n <= 4 ? 'aktívni ľudia' : 'aktívnych ľudí'}`;

export default async function Branches({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const f = parseBranchFilters(sp);
  const { supa } = await requireStaff('admin');
  const [{ data, error }, { data: staffRows }] = await Promise.all([
    supa.from('branches').select('id, name, city, street, zip, phone, email, active').order('name').limit(500),
    supa.from('staff').select('branch_id').eq('active', true).limit(2000),
  ]);
  const all = (data ?? []) as BranchRow[];
  const people = new Map<string, number>();
  for (const s of (staffRows ?? []) as { branch_id: string | null }[]) if (s.branch_id) people.set(s.branch_id, (people.get(s.branch_id) ?? 0) + 1);
  const rows = filterBranches(all, f);
  const pages = Math.max(1, Math.ceil(rows.length / f.n));
  const page = Math.min(f.p, pages);
  const shown = rows.slice((page - 1) * f.n, page * f.n);
  const editing = sp.upravit ? all.find((b) => b.id === sp.upravit) : undefined;
  const th = 'px-3 py-3 text-left text-base font-semibold uppercase text-muted';
  const label = 'mb-1.5 block text-base font-medium';

  return (
    <>
      <PageTitle lead="Pobočky NajBývania: adresa, telefón a e-mail. Pobočku, v ktorej sú ľudia alebo záznamy, nemažeme, len ju vypneme.">Pobočky</PageTitle>
      <Flash ok={sp.ok} error={sp.chyba ?? (error ? 'Pobočky sa nepodarilo načítať.' : undefined)} />

      <form method="get" action="/crm/pobocky/" role="search" className="rounded-2xl border border-subtle bg-white p-5 shadow-card">
        <h2 className="mb-3 text-xl font-semibold">Filter záznamov</h2>
        <label className="block md:w-1/3"><span className="sr-only">Stav</span>
          <select name="stav" defaultValue={f.stav} className={inputStyles}>
            <option value="">Stav</option><option value="aktivna">Aktívna</option><option value="neaktivna">Neaktívna</option>
          </select></label>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <label className="block"><span className="sr-only">Počet záznamov</span>
            <select name="n" defaultValue={String(f.n)} className={`${inputStyles} !w-24`}>{BRANCH_PAGE_SIZES.map((s) => <option key={s} value={s}>{s}</option>)}</select></label>
          <label className="relative w-full sm:w-72">
            <span className="sr-only">Hľadať pobočku</span>
            <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-muted" />
            <input name="q" defaultValue={f.q} placeholder="Hľadať pobočku" className={`${inputStyles} pl-10`} />
          </label>
          <button type="submit" className="min-h-11 rounded-xl border-2 border-green-950 bg-white px-4 font-semibold hover:bg-green-50">Použiť</button>
          <Link prefetch={false} href={branchesHref(f, { n: 10, p: 1 }, '/crm/pobocky/csv/')} className="ml-auto inline-flex min-h-11 items-center gap-2 rounded-xl border border-control bg-white px-4 font-medium hover:bg-green-50">
            <Download aria-hidden className="size-5" /> Export
          </Link>
          <a href="#pobocka" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-green-950 px-4 font-semibold text-white hover:bg-green-900">
            <Plus aria-hidden className="size-5" /> Pridať pobočku
          </a>
        </div>
      </form>

      <div className="scroll-hint mt-4 overflow-x-auto rounded-2xl border border-subtle bg-white shadow-card">
        <table className="tabular cards-sm w-full md:min-w-[56rem] text-left">
          <thead className="border-b border-subtle">
            <tr>
              <th scope="col" className={th}>Názov</th><th scope="col" className={th}>Adresa</th><th scope="col" className={th}>Telefón</th>
              <th scope="col" className={th}>E-mail</th><th scope="col" className={th}>Stav</th><th scope="col" className={th}>Akcie</th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <tr><td colSpan={6} className="px-4 py-6 text-center text-muted">
                {f.q || f.stav ? <>Pre tento filter nič nemáme. <Link className="text-green-700 underline" href="/crm/pobocky/">Zrušiť filter</Link></> : 'Zatiaľ tu nie je žiadna pobočka.'}
              </td></tr>
            ) : shown.map((b) => (
              <tr key={b.id} className={`border-t border-subtle align-middle ${b.active ? '' : 'opacity-75'}`}>
                <td data-label="Názov" className="px-3 py-3 font-semibold">{b.name}<span className="block text-base font-normal text-muted">{peopleLabel(people.get(b.id) ?? 0)}</span></td>
                <td data-label="Adresa" className="px-3 py-3">{branchAddress(b) || '–'}{!b.street ? <span className="block text-base text-muted">ulica nie je doplnená</span> : null}</td>
                <td data-label="Telefón" className="px-3 py-3">{b.phone ?? '–'}</td>
                <td data-label="E-mail" className="px-3 py-3">{b.email ? <a href={`mailto:${b.email}`} className="text-green-700 underline">{b.email}</a> : '–'}</td>
                <td data-label="Stav" className="px-3 py-3">
                  <span className={`inline-flex rounded-full px-2.5 py-0.5 text-base font-semibold ring-1 ring-inset ${b.active ? TONE.emerald.badge : TONE.amber.badge}`}>{b.active ? 'Aktívna' : 'Neaktívna'}</span>
                </td>
                <td data-label="Akcie" className="px-3 py-3">
                  <span className="flex flex-wrap items-center gap-2">
                    <Link href={`/crm/pobocky/?upravit=${b.id}#pobocka`} aria-label={`Upraviť: ${b.name}`} title="Upraviť" className="grid size-11 place-items-center rounded-full text-green-950 hover:bg-green-50"><Pencil aria-hidden className="size-5" /></Link>
                    <form action={setBranchActive}>
                      <input type="hidden" name="id" value={b.id} /><input type="hidden" name="from" value="pobocky" /><input type="hidden" name="active" value={b.active ? '0' : '1'} />
                      <button type="submit" className="min-h-11 rounded-xl border border-control bg-white px-3 font-medium hover:bg-green-50">{b.active ? 'Vypnúť' : 'Zapnúť'}</button>
                    </form>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-subtle px-4 py-3 text-muted">
          <span>Záznamy {rows.length === 0 ? 0 : (page - 1) * f.n + 1} až {Math.min(page * f.n, rows.length)} z celkom {rows.length}</span>
          <span className="flex gap-2">
            {page > 1 && <Link href={branchesHref(f, { p: page - 1 })} className="inline-flex min-h-11 items-center rounded-xl border border-control px-4 font-medium text-green-950">Predchádzajúca</Link>}
            {page < pages && <Link href={branchesHref(f, { p: page + 1 })} className="inline-flex min-h-11 items-center rounded-xl border border-control px-4 font-medium text-green-950">Ďalšia</Link>}
          </span>
        </div>
      </div>

      <section id="pobocka" className="mt-6 rounded-2xl border border-subtle bg-white p-5 shadow-card" aria-labelledby="pobocka-h">
        <h2 id="pobocka-h" className="text-xl font-semibold">{editing ? `Upraviť pobočku: ${editing.name}` : 'Pridať pobočku'}</h2>
        <form key={editing?.id ?? 'new'} action={saveBranch} className="mt-4 grid gap-4 sm:grid-cols-2">
          {editing && <input type="hidden" name="id" value={editing.id} />}
          <div><label htmlFor="b-name" className={label}>Názov</label>
            <input id="b-name" name="name" required maxLength={120} defaultValue={editing?.name} autoComplete="off" className={inputStyles} /></div>
          <div><label htmlFor="b-city" className={label}>Mesto</label>
            <input id="b-city" name="city" required maxLength={120} defaultValue={editing?.city} autoComplete="off" className={inputStyles} /></div>
          <div><label htmlFor="b-street" className={label}>Ulica a číslo</label>
            <input id="b-street" name="street" maxLength={200} defaultValue={editing?.street ?? ''} autoComplete="off" className={inputStyles} /></div>
          <div><label htmlFor="b-zip" className={label}>PSČ</label>
            <input id="b-zip" name="zip" maxLength={12} defaultValue={editing?.zip ?? ''} autoComplete="off" className={inputStyles} /></div>
          <div><label htmlFor="b-phone" className={label}>Telefón</label>
            <input id="b-phone" name="phone" type="tel" maxLength={40} defaultValue={editing?.phone ?? ''} autoComplete="off" className={inputStyles} /></div>
          <div><label htmlFor="b-email" className={label}>E-mail</label>
            <input id="b-email" name="email" type="email" maxLength={254} defaultValue={editing?.email ?? ''} autoComplete="off" className={inputStyles} /></div>
          <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
            <Button type="submit">Uložiť</Button>
            {editing && <Link href="/crm/pobocky/" className="inline-flex min-h-11 items-center rounded-xl border border-control px-4 font-medium">Zrušiť úpravu</Link>}
          </div>
        </form>
      </section>
      {all.length === 0 && <Empty>Zatiaľ tu nie je žiadna pobočka.</Empty>}
    </>
  );
}
