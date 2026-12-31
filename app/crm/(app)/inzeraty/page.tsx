import type { Metadata } from 'next';
import Link from '@/components/crm-link';
import { Eye, ImageOff, MapPin, Search, UserRound } from 'lucide-react';
import { requireStaff } from '@/lib/crm/session';
import { signedUrls } from '@/lib/crm/service';
import { Empty, Flash, PageTitle, dateTime, one } from '@/components/crm-ui';
import { buttonStyles } from '@/components/ui/button';
import { inputStyles } from '@/components/ui/field';
import { AdStatusBadge, portalStateLabel, type PortalRow } from '@/components/ad-status';
import { AdImport } from '@/components/ad-import';
import { cleanSearch } from '@/lib/crm/listing';
import { AD_BUCKET, AD_TABS, PORTALS, adPrice, parseAdTab, statusesFor, thumbPath, webDiff, type Ad, type AdTab } from '@/lib/crm/ads';
import { propertyTypeLabel, transactionLabel } from '@/lib/crm/mandate';

export const metadata: Metadata = { title: 'Inzeráty' };
export const dynamic = 'force-dynamic';

const LIMIT = 120;
interface Row extends Pick<Ad, 'id' | 'title' | 'status' | 'transaction' | 'property_type' | 'locality' | 'price' | 'price_on_request' | 'broker_id' | 'web_status' | 'web_price' | 'web_price_on_request' | 'web_changed_at'> {
  broker: { full_name: string } | { full_name: string }[] | null; photos: { storage_path: string; position: number }[]; portals: PortalRow[];
}

function href(tab: AdTab, q: string, mine: boolean): string {
  const p = new URLSearchParams();
  if (tab !== 'ponuka') p.set('stav', tab);
  if (q) p.set('q', q);
  if (mine) p.set('moje', '1');
  return `/crm/inzeraty/${p.size > 0 ? `?${p}` : ''}`;
}

export default async function Listings({ searchParams }: { searchParams: Promise<{ ok?: string; chyba?: string; stav?: string; q?: string; moje?: string }> }) {
  const sp = await searchParams;
  const { supa, me } = await requireStaff('broker', 'admin');
  const tab = parseAdTab(sp.stav);
  const q = cleanSearch(sp.q);
  const mine = sp.moje === '1';
  const statuses = statusesFor(tab);

  let query = supa.from('crm_listings')
    .select('id, title, status, transaction, property_type, locality, price, price_on_request, broker_id, web_status, web_price, web_price_on_request, web_changed_at, broker:staff(full_name), photos:crm_listing_photos(storage_path, position), portals:crm_listing_portals(portal, state, external_url, views, views_at, last_error, confirmed_at, exported_at)')
    .order('created_at', { ascending: false })
    .order('position', { referencedTable: 'photos' })
    .limit(1, { referencedTable: 'photos' })
    .limit(LIMIT);
  if (statuses) query = query.in('status', statuses);
  if (mine) query = query.eq('broker_id', me.id);
  if (q) query = query.or(`title.ilike.%${q}%,locality.ilike.%${q}%`);
  // Nevyriešené zmeny z dennej kontroly webu, ktoré smie prihlásený vyriešiť, a čas poslednej kontroly.
  let pending = supa.from('crm_listings').select('id, title, status, transaction, price, price_on_request, web_status, web_price, web_price_on_request, web_changed_at')
    .not('web_changed_at', 'is', null).order('web_changed_at', { ascending: false }).limit(50);
  if (me.role !== 'admin') pending = pending.eq('broker_id', me.id);
  const [{ data, error }, { data: pendingRows }, { data: checked }] = await Promise.all([
    query, pending, supa.from('crm_listings').select('web_checked_at').not('web_checked_at', 'is', null).order('web_checked_at', { ascending: false }).limit(1),
  ]);
  const changes = ((pendingRows ?? []) as unknown as Row[]).filter((r) => webDiff(r).length > 0);
  const checkedAt = (checked?.[0] as { web_checked_at: string } | undefined)?.web_checked_at ?? null;
  const rows = (data ?? []) as unknown as Row[];
  const thumbs = await signedUrls(AD_BUCKET, rows.flatMap((r) => (r.photos[0] ? [thumbPath(r.photos[0].storage_path)] : [])));

  return (
    <div>
      <PageTitle lead="Ponuka kancelárie a jej zverejnenie na portáloch. Nový inzerát vytvoríte v detaile náboru.">Inzeráty</PageTitle>
      <Flash ok={sp.ok} error={sp.chyba ?? (error ? 'Inzeráty sa nepodarilo načítať.' : undefined)} />

      <p className="mb-5"><Link href="/crm/inzeraty/nehnutelnosti/" className={buttonStyles({ variant: 'secondary' })}>Nehnutelnosti.sk: čo treba doplniť</Link></p>

      <div className="mb-5 flex flex-col gap-3">
        <nav aria-label="Stav inzerátu" className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] lg:mx-0 lg:px-0">
          <ul className="flex w-max gap-1 rounded-xl bg-white p-1 shadow-card ring-1 ring-subtle">
            {AD_TABS.map((t) => (
              <li key={t.value}>
                <Link href={href(t.value, q, mine)} aria-current={tab === t.value ? 'page' : undefined}
                  className={'inline-flex min-h-10 items-center rounded-lg px-3 text-base font-medium ' + (tab === t.value ? 'bg-green-950 text-white' : 'text-green-950 hover:bg-green-50')}>{t.label}</Link>
              </li>
            ))}
          </ul>
        </nav>
        <form method="get" action="/crm/inzeraty/" role="search" className="flex flex-wrap items-center gap-2">
          {tab !== 'ponuka' && <input type="hidden" name="stav" value={tab} />}
          <label className="relative w-full sm:w-80">
            <span className="sr-only">Hľadať názov alebo obec</span>
            <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-muted" />
            <input name="q" defaultValue={q} placeholder="Hľadať názov, obec…" className={`${inputStyles} pl-10`} />
          </label>
          <label className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-white px-3 ring-1 ring-subtle">
            <input type="checkbox" name="moje" value="1" defaultChecked={mine} className="size-5" /> Len moje
          </label>
          <button type="submit" className="min-h-11 rounded-xl border-2 border-green-950 bg-white px-4 font-semibold hover:bg-green-50">Hľadať</button>
        </form>
      </div>

      {changes.length > 0 && (
        <section aria-labelledby="zmeny" className="mb-5 rounded-2xl border border-warning bg-warning-bg p-4 text-warning">
          <h2 id="zmeny" className="text-lg font-semibold">Zmeny na webe ({changes.length})</h2>
          <ul className="mt-2 space-y-1">
            {changes.map((r) => (
              <li key={r.id}><Link href={`/crm/inzeraty/${r.id}/`} className="font-semibold underline">{r.title}</Link>: {webDiff(r).map((d) => `${d.label.toLowerCase()} ${d.crm} → ${d.web}`).join(', ')}</li>
            ))}
          </ul>
        </section>
      )}

      {rows.length === 0 ? (
        <Empty>{q || mine || tab !== 'ponuka' ? <>Pre tento filter nič nemáme. <Link className="text-green-700 underline" href="/crm/inzeraty/">Zrušiť filter</Link></> : 'Zatiaľ žiadne inzeráty v ponuke.'}</Empty>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((r) => {
            const src = r.photos[0] ? thumbs.get(thumbPath(r.photos[0].storage_path)) : undefined;
            const seen = r.portals.filter((p) => p.views != null);
            return (
              <li key={r.id} className="lift relative flex flex-col overflow-hidden rounded-2xl border border-subtle bg-white shadow-card hover:shadow-lift">
                <div className="relative aspect-[3/2] bg-surface">
                  {src
                    // eslint-disable-next-line @next/next/no-img-element -- krátkodobý podpísaný odkaz, náhľad je už zmenšený
                    ? <img src={src} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" />
                    : <span className="grid size-full place-items-center text-muted"><ImageOff aria-hidden className="size-10" /><span className="sr-only">Bez fotky</span></span>}
                  <AdStatusBadge status={r.status} className="absolute bottom-3 left-3" />
                </div>
                <div className="flex flex-1 flex-col gap-1.5 p-4">
                  <p className="text-base font-medium text-green-700">{r.property_type ? propertyTypeLabel(r.property_type) : 'Typ nezadaný'}, {transactionLabel(r.transaction).toLowerCase()}</p>
                  <h2 className="text-lg font-semibold leading-snug"><Link href={`/crm/inzeraty/${r.id}/`} className="card-link hover:underline">{r.title}</Link></h2>
                  <p className="flex items-center gap-1.5 text-muted"><MapPin aria-hidden className="size-4 shrink-0" /> {r.locality ?? 'Obec nezadaná'}</p>
                  <p className="flex items-center gap-1.5 text-muted"><UserRound aria-hidden className="size-4 shrink-0" /> {one(r.broker)?.full_name ?? 'Bez makléra'}</p>
                  <p className="tabular mt-auto border-t border-subtle pt-3 text-xl font-bold">{adPrice(r)}</p>
                  {r.portals.length > 0 && (
                    <ul className="text-base text-muted">
                      {r.portals.map((p) => <li key={p.portal}>{PORTALS[p.portal].label}: {portalStateLabel(p.portal, p.state, p.exported_at)}</li>)}
                    </ul>
                  )}
                  {seen.length > 0 && <p className="tabular flex items-center gap-1.5 text-base"><Eye aria-hidden className="size-4" /> {seen.map((p) => `${PORTALS[p.portal].label} ${new Intl.NumberFormat('sk-SK').format(p.views!)} zobrazení`).join(', ')}</p>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {rows.length === LIMIT && <p className="mt-3 text-muted">Zobrazuje sa najnovších {LIMIT} inzerátov, zúžte hľadanie alebo stav.</p>}
      {me.role === 'admin' && <div className="mt-8"><AdImport checkedAt={checkedAt ? dateTime(checkedAt) : null} /></div>}
    </div>
  );
}
