import type { Metadata } from 'next';
import Link from 'next/link';
import { Search } from 'lucide-react';
import { requireStaff } from '@/lib/crm/session';
import { Empty, Flash, PageTitle } from '@/components/crm-ui';
import { inputStyles } from '@/components/ui/field';
import { CLIENT_VIEWS, clientDisplayName, clientSource, clientsHref, parseClientFilters } from '@/lib/crm/clients';

export const metadata: Metadata = { title: 'Klienti' };
export const dynamic = 'force-dynamic';

interface Row {
  id: string; full_name: string; phone: string | null; email: string | null; owner_id: string | null; source: string;
  is_company: boolean | null; company_name: string | null; created_at: string; anonymized_at: string | null;
  mandates: { count: number }[] | null;
}

export default async function Clients({ searchParams }: { searchParams: Promise<{ q?: string; zobrazenie?: string; chyba?: string }> }) {
  const sp = await searchParams;
  const { supa, me } = await requireStaff('broker', 'admin');
  const isAdmin = me.role === 'admin';
  const f = parseClientFilters(sp, isAdmin);

  let query = supa
    .from('clients')
    .select('id, full_name, phone, email, owner_id, source, is_company, company_name, created_at, anonymized_at, mandates(count)')
    .is('anonymized_at', null)
    .order('full_name', { ascending: true })
    .limit(200);
  let unassignedQuery = supa.from('clients').select('id', { count: 'exact', head: true }).is('owner_id', null).is('anonymized_at', null);
  if (f.view === 'moji') query = query.eq('owner_id', me.id);
  if (f.view === 'nepridelenia') query = query.is('owner_id', null);
  if (f.q) {
    const like = `%${f.q}%`;
    query = query.or(`full_name.ilike.${like},phone.ilike.${like},email.ilike.${like},company_name.ilike.${like}`);
  }
  const [{ data, error }, { count: unassigned }, { data: staffData }] = await Promise.all([
    query,
    isAdmin ? unassignedQuery : Promise.resolve({ count: 0 }),
    isAdmin ? supa.from('staff').select('id, full_name').limit(500) : Promise.resolve({ data: null }),
  ]);
  const rows = (data ?? []) as unknown as Row[];
  const names = new Map(((staffData ?? []) as { id: string; full_name: string }[]).map((s) => [s.id, s.full_name]));

  return (
    <>
      <PageTitle lead={isAdmin ? 'Všetci klienti kancelárie. Nepridelených klientov (napr. z importu) pridelíte makléra v detaile.' : 'Vaši klienti. Detail ukáže kontakt, nábory a poznámky.'}>Klienti</PageTitle>
      <p className="mb-4"><Link href="/crm/klienti/import/" className="inline-flex min-h-11 items-center rounded-xl border-2 border-green-950 bg-white px-4 font-semibold hover:bg-green-50">Importovať z CSV</Link></p>
      <Flash error={sp.chyba ?? (error ? 'Klientov sa nepodarilo načítať.' : undefined)} />

      {isAdmin && (
        <nav aria-label="Zobrazenie klientov" className="mb-4">
          <ul className="flex w-max gap-1 rounded-xl bg-white p-1 shadow-card ring-1 ring-subtle">
            {CLIENT_VIEWS.map((v) => (
              <li key={v.value}>
                <Link href={clientsHref(f, { view: v.value })} aria-current={f.view === v.value ? 'page' : undefined}
                  className={'inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-base font-medium ' + (f.view === v.value ? 'bg-green-950 text-white' : 'text-green-950 hover:bg-green-50')}>
                  {v.label}
                  {v.value === 'nepridelenia' && <span className={'tabular rounded-full px-1.5 text-base ' + (f.view === v.value ? 'bg-white/15' : 'bg-surface text-muted')}>{unassigned ?? 0}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}

      <form method="get" action="/crm/klienti/" className="mb-5 flex flex-wrap items-center gap-2" role="search">
        {f.view !== 'vsetci' && <input type="hidden" name="zobrazenie" value={f.view} />}
        <label className="relative w-full sm:w-80">
          <span className="sr-only">Hľadať meno, telefón alebo e-mail</span>
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-muted" />
          <input name="q" defaultValue={f.q} placeholder="Hľadať meno, telefón, e-mail…" className={`${inputStyles} pl-10`} />
        </label>
        <button type="submit" className="min-h-11 rounded-xl border-2 border-green-950 bg-white px-4 font-semibold hover:bg-green-50">Hľadať</button>
      </form>

      {rows.length === 0 ? (
        <Empty>
          {f.q || f.view !== 'vsetci'
            ? <>Pre tento filter nič nemáme. <Link className="text-green-700 underline" href="/crm/klienti/">Zrušiť filter</Link></>
            : 'Zatiaľ nemáte žiadnych klientov. Vzniknú pri novom nábore alebo pridelenom ocenení.'}
        </Empty>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {rows.map((c) => {
            const mandates = c.mandates?.[0]?.count ?? 0;
            return (
              <li key={c.id} className="rounded-2xl border border-subtle bg-white p-4 shadow-card">
                <Link href={`/crm/klienti/${c.id}/`} className="text-lg font-semibold underline-offset-4 hover:underline">{clientDisplayName(c)}</Link>
                <p className="mt-1 text-muted">{[c.phone, c.email].filter(Boolean).join(' · ') || 'Bez kontaktu'}</p>
                <p className="mt-1 flex flex-wrap gap-x-3 text-muted">
                  <span>{mandates === 0 ? 'Bez náboru' : mandates === 1 ? '1 nábor' : `${mandates} nábory`}</span>
                  <span>{clientSource(c.source)}</span>
                  {isAdmin && <span className={c.owner_id ? '' : 'font-semibold text-warning'}>{c.owner_id ? names.get(c.owner_id) ?? 'Maklér' : 'Nepridelený'}</span>}
                </p>
              </li>
            );
          })}
        </ul>
      )}
      {rows.length === 200 && <p className="mt-3 text-muted">Zobrazuje sa prvých 200 klientov, zúžte hľadanie.</p>}
    </>
  );
}
