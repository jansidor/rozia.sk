import type { Metadata } from 'next';
import Link from 'next/link';
import { ViewTransition } from 'react';
import { NAV_SLIDE, FILTER_ITEM } from '@/lib/crm/motion';
import { Search } from 'lucide-react';
import { requireStaff } from '@/lib/crm/session';
import { Empty, Flash, PageTitle, one } from '@/components/crm-ui';
import { inputStyles } from '@/components/ui/field';
import { PropertyCard } from '@/components/crm-property-card';
import { STATUS_TABS, countByStatus, filterHref, parseFilters } from '@/lib/crm/listing';

export const metadata: Metadata = { title: 'Nehnuteľnosti' };

interface Row {
  id: string; title: string; status: string; property_type: string | null; transaction: string; created_at: string;
  address: string | null; asking_price: number | null; area_m2: number | null; lv_no: string | null; broker_id: string;
  client: { full_name: string } | { full_name: string }[] | null;
}

export default async function Mandates({ searchParams }: { searchParams: Promise<{ ok?: string; chyba?: string; stav?: string; q?: string; moje?: string }> }) {
  const sp = await searchParams;
  const f = parseFilters(sp);
  const { supa, me } = await requireStaff('broker', 'admin');
  const isAdmin = me.role === 'admin';
  const mine = isAdmin ? f.mine : false; // maklér aj tak vidí len svoje (RLS)

  let query = supa
    .from('mandates')
    .select('id, title, status, property_type, transaction, created_at, address, asking_price, area_m2, lv_no, broker_id, client:clients(full_name)')
    .order('created_at', { ascending: false })
    .limit(120);
  let countQuery = supa.from('mandates').select('status').limit(5000);
  if (f.stav !== 'vsetky') query = query.eq('status', f.stav);
  if (mine) {
    query = query.eq('broker_id', me.id);
    countQuery = countQuery.eq('broker_id', me.id);
  }
  if (f.q) {
    const like = `%${f.q}%`;
    const or = `title.ilike.${like},address.ilike.${like},lv_no.ilike.${like}`;
    query = query.or(or);
    countQuery = countQuery.or(or);
  }
  const [{ data, error }, { data: statuses }] = await Promise.all([query, countQuery]);
  const rows = (data ?? []) as unknown as Row[];
  const counts = countByStatus((statuses ?? []) as { status: string }[]);

  return (
    <ViewTransition {...NAV_SLIDE}>
    <div>
      <PageTitle lead={isAdmin ? 'Všetky nábory kancelárie.' : 'Vaše nábory od podpisu po odovzdanie.'}>Nehnuteľnosti</PageTitle>
      <Flash ok={sp.ok} error={sp.chyba ?? (error ? 'Nábory sa nepodarilo načítať.' : undefined)} />

      <div className="mb-5 flex flex-col gap-3">
        <nav aria-label="Stav náboru" className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] lg:mx-0 lg:px-0">
          <ul className="flex w-max gap-1 rounded-xl bg-white p-1 shadow-card ring-1 ring-subtle">
            {STATUS_TABS.map((t) => {
              const active = f.stav === t.value;
              return (
                <li key={t.value}>
                  <Link
                    href={filterHref(f, { stav: t.value })}
                    transitionTypes={['crm-filter']}
                    aria-current={active ? 'page' : undefined}
                    className={'inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-base font-medium ' + (active ? 'bg-green-950 text-white' : 'text-green-950 hover:bg-green-50')}
                  >
                    {t.label}
                    <span className={'tabular rounded-full px-1.5 text-base ' + (active ? 'bg-white/15' : 'bg-surface text-muted')}>{counts[t.value]}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <form method="get" action="/crm/nabory/" className="flex flex-wrap items-center gap-2" role="search">
          {f.stav !== 'vsetky' && <input type="hidden" name="stav" value={f.stav} />}
          <label className="relative w-full sm:w-80">
            <span className="sr-only">Hľadať názov, adresu alebo číslo LV</span>
            <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-muted" />
            <input name="q" defaultValue={f.q} placeholder="Hľadať adresu, názov, LV…" className={`${inputStyles} pl-10`} />
          </label>
          {isAdmin && (
            <label className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-white px-3 ring-1 ring-subtle">
              <input type="checkbox" name="moje" value="1" defaultChecked={f.mine} className="size-5" /> Len moje
            </label>
          )}
          <button type="submit" className="min-h-11 rounded-xl border-2 border-green-950 bg-white px-4 font-semibold hover:bg-green-50">Hľadať</button>
        </form>
      </div>

      {rows.length === 0 ? (
        <Empty>
          {f.q || f.stav !== 'vsetky' || mine
            ? <>Pre tento filter nič nemáme. <Link className="text-green-700 underline" href="/crm/nabory/">Zrušiť filter</Link></>
            : 'Zatiaľ žiadne nábory. Vytvorte nový tlačidlom Nový nábor nehnuteľnosti alebo z prideleného ocenenia.'}
        </Empty>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((r) => (
            <ViewTransition key={r.id} name={`karta-${r.id}`} {...FILTER_ITEM}>
              <li className="flex">
                <div className="w-full">
                  <PropertyCard p={{ ...r, clientName: one(r.client)?.full_name ?? null }} />
                </div>
              </li>
            </ViewTransition>
          ))}
        </ul>
      )}
      {rows.length === 120 && <p className="mt-3 text-muted">Zobrazuje sa najnovších 120 nehnuteľností, zúžte hľadanie alebo stav.</p>}
    </div>
    </ViewTransition>
  );
}
