import type { Metadata } from 'next';
import Link from '@/components/crm-link';
import { Plus } from 'lucide-react';
import { ButtonLink } from '@/components/ui/button';
import { requireStaff } from '@/lib/crm/session';
import { webLeads, type WebLead, type WebLeadKind } from '@/lib/crm/service';
import { Empty, Flash, PageTitle, dateTime, mailHref, one } from '@/components/crm-ui';
import { propertyTypeLabel } from '@/lib/crm/mandate';
import { describeWish, matchOffers, type OfferRow, type Wish } from '@/lib/crm/wishes';
import { inquirySources, parseInquirySource } from '@/lib/crm/inquiry-sources';

export const metadata: Metadata = { title: 'Dopyty' };
export const dynamic = 'force-dynamic';

const KIND_SK: Record<WebLeadKind, string> = { kariera: 'Kariéra', kontakt: 'Kontakt', dopyt: 'Dopyt k inzerátu', ocenenie: 'Ocenenie' };

interface WishRow extends Wish { client_id: string; created_at: string; client: { full_name: string } | { full_name: string }[] | null }

/** Jednotný riadok: dopyt zapísaný v CRM aj dopyt z webového formulára majú rovnaké stĺpce. */
interface Item { key: string; at: string; source: 'CRM' | 'Web' | 'Nacenime'; who: string; href: string | null; contact: Contact; place: string; type: string; note: string | null }
type Contact = { phone: string | null; email: string | null };

interface ValuationRow {
  id: string; property_type: string | null; city_slug: string | null; area_m2: number | null; created_at: string;
  client: { full_name: string; phone: string | null; email: string | null } | { full_name: string; phone: string | null; email: string | null }[] | null;
}

/** Ocenenie z nacenime.sk (predávajúci chce odhad) ako riadok zoznamu; odkaz vedie na detail ocenenia. */
function valuationItem(v: ValuationRow): Item {
  const c = one(v.client);
  return {
    key: `n-${v.id}`, at: v.created_at, source: 'Nacenime', who: c?.full_name ?? 'Klient', href: `/crm/ocenenia/${v.id}/`, contact: { phone: c?.phone ?? null, email: c?.email ?? null },
    place: v.city_slug ?? '–', type: v.property_type ?? 'Nehnuteľnosť', note: v.area_m2 ? `Ocenenie, ${v.area_m2} m²` : 'Ocenenie',
  };
}

function webItem(l: WebLead): Item {
  const p = l.payload ?? {};
  const place = [p.locality, p.address].find((x) => typeof x === 'string' && x) as string | undefined;
  const context = typeof p.context === 'string' && p.context ? p.context : null;
  return {
    key: `w-${l.id}`, at: l.created_at, source: 'Web', who: l.name, href: null, contact: { phone: l.phone, email: l.email },
    place: place ?? '–', type: KIND_SK[l.kind] ?? l.kind, note: [context, l.message].filter(Boolean).join(' · ') || null,
  };
}

export default async function Inquiries({ searchParams }: { searchParams: Promise<{ zdroj?: string; ok?: string; chyba?: string; klient?: string }> }) {
  const sp = await searchParams;
  const { supa, me } = await requireStaff('broker', 'admin');
  const isAdmin = me.role === 'admin';
  const source = parseInquirySource(sp.zdroj, isAdmin);

  const valuationsQuery = supa.from('valuations').select('id, property_type, city_slug, area_m2, created_at, client:clients(full_name, phone, email)').eq('source', 'nacenime').neq('status', 'archiv').order('created_at', { ascending: false }).limit(300);
  const [{ data: wData, error: wErr }, leads, { data: vData, error: vErr }] = await Promise.all([
    source === 'web' || source === 'nacenime'
      ? Promise.resolve({ data: [] as unknown[], error: null })
      : supa.from('client_wishes').select('id, client_id, transaction, property_type, localities, price_min, price_max, area_min, rooms_min, created_at, client:clients(full_name)').order('created_at', { ascending: false }).limit(300),
    isAdmin && (source === 'vsetky' || source === 'web') ? webLeads(null) : Promise.resolve([] as WebLead[]),
    source === 'vsetky' || source === 'nacenime'
      ? (isAdmin ? valuationsQuery : valuationsQuery.eq('assigned_to', me.id))
      : Promise.resolve({ data: [] as unknown[], error: null }),
  ]);
  const wishes = (wData ?? []) as unknown as WishRow[];
  // Po uložení dopytu: koľko aktívnych ponúk zodpovedá kritériám klienta (odkaz vedie na ne).
  const savedFor = sp.ok && sp.klient && /^[0-9a-f-]{36}$/i.test(sp.klient) ? sp.klient : null;
  const savedWishes = savedFor ? wishes.filter((w) => w.client_id === savedFor) : [];
  const { data: offerData } = savedWishes.length > 0
    ? await supa.from('crm_listings').select('id, title, transaction, property_type, locality, price, price_on_request, area_m2, rooms').eq('status', 'aktivny').limit(1000)
    : { data: [] };
  const offerCount = savedWishes.length > 0 ? matchOffers(savedWishes, (offerData ?? []) as OfferRow[], 1000).length : null;
  const items: Item[] = [
    ...wishes.map<Item>((w) => ({
      key: `c-${w.id}`, at: w.created_at, source: 'CRM', who: one(w.client)?.full_name ?? 'Klient', href: `/crm/klienti/${w.client_id}/`, contact: { phone: null, email: null },
      place: w.localities.length ? w.localities.join(', ') : '–', type: w.property_type ? propertyTypeLabel(w.property_type) : 'Akýkoľvek typ',
      note: describeWish(w),
    })),
    ...(leads ?? []).map(webItem),
    ...((vData ?? []) as unknown as ValuationRow[]).map(valuationItem),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

  const tab = (active: boolean) => `inline-flex min-h-10 items-center rounded-lg px-3 text-base font-medium ${active ? 'bg-green-950 text-white' : 'text-green-950 hover:bg-green-50'}`;
  const th = 'whitespace-nowrap px-3 py-3 text-left text-base font-semibold uppercase text-muted';

  return (
    <>
      <PageTitle lead="Čo klienti hľadajú: dopyty zapísané v CRM aj správy z formulárov na webe rozia.sk a ocenenia z nacenime.sk, v rovnakom zozname.">Dopyty</PageTitle>
      <Flash ok={sp.ok} error={sp.chyba ?? (wErr || vErr ? 'Dopyty sa nepodarilo načítať.' : undefined)} />
      {savedFor && offerCount !== null && (
        <p className="-mt-2 mb-4"><Link href={`/crm/klienti/${savedFor}/#hlada`} className="inline-flex min-h-11 items-center font-semibold text-green-700 underline-offset-4 hover:underline">Zobraziť ponuky ({offerCount})</Link></p>
      )}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        {(
          <nav aria-label="Zdroj dopytov">
            <ul className="flex w-max gap-1 rounded-xl bg-white p-1 shadow-card ring-1 ring-subtle">
              {inquirySources(isAdmin).map((s) => (
                <li key={s.value}><Link href={s.value === 'vsetky' ? '/crm/dopyty/' : `/crm/dopyty/?zdroj=${s.value}`} aria-current={source === s.value ? 'page' : undefined} className={tab(source === s.value)}>{s.label}</Link></li>
              ))}
            </ul>
          </nav>
        )}
        <ButtonLink href="/crm/dopyty/novy/"><Plus aria-hidden className="size-5" /> Pridať dopyt</ButtonLink>
      </div>
      {isAdmin && leads === null && (source === 'vsetky' || source === 'web') && (
        <p role="alert" className="mb-4 text-danger">Dopyty z webu sa nepodarilo načítať. Skontrolujte, či má server nastavený servisný kľúč Supabase.</p>
      )}
      {items.length === 0 ? (
        <Empty>Zatiaľ žiadne dopyty.</Empty>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-subtle bg-white shadow-card">
          <table className="tabular cards-sm w-full md:min-w-[52rem] text-left">
            <thead className="border-b border-subtle">
              <tr><th scope="col" className={th}>Klient</th><th scope="col" className={th}>Lokalita</th><th scope="col" className={th}>Typ nehnuteľnosti</th><th scope="col" className={th}>Zdroj</th><th scope="col" className={th}>Pridané</th><th scope="col" className={th}>Kontakt a poznámka</th></tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.key} className="border-t border-subtle align-top">
                  <td data-label="Klient" className="px-3 py-3 font-semibold">{i.href ? <Link href={i.href} className="underline-offset-4 hover:underline">{i.who}</Link> : i.who}</td>
                  <td data-label="Lokalita" className="px-3 py-3">{i.place}</td>
                  <td data-label="Typ nehnuteľnosti" className="px-3 py-3">{i.type}</td>
                  <td data-label="Zdroj" className="px-3 py-3">{i.source}</td>
                  <td data-label="Pridané" className="whitespace-nowrap px-3 py-3">{dateTime(i.at)}</td>
                  <td data-label="Kontakt a poznámka" className="px-3 py-3">
                    {i.contact.phone && <a className="text-green-700 underline" href={`tel:${i.contact.phone.replace(/\s/g, '')}`}>{i.contact.phone}</a>}
                    {i.contact.phone && i.contact.email && ' · '}
                    {i.contact.email && <a className="text-green-700 underline" href={mailHref(i.contact.email)}>{i.contact.email}</a>}
                    {i.note && <span className="block text-muted">{i.note}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
