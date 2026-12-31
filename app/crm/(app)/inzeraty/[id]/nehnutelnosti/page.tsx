import type { Metadata } from 'next';
import Link from '@/components/crm-link';
import { notFound } from 'next/navigation';
import { requireStaff } from '@/lib/crm/session';
import { Flash, PageTitle, dateTime } from '@/components/crm-ui';
import { Button } from '@/components/ui/button';
import { portalStateLabel } from '@/components/ad-status';
import { NehForm } from '@/components/neh-form';
import { NehMissing } from '@/components/neh-missing';
import { setListingPortal } from '../../../../listing-actions';
import { adPrice, portalConnected, type PortalState } from '@/lib/crm/ads';
import { missingCount, missingForNeh, type NehData } from '@/lib/crm/nehnutelnosti';
import { AD_FILL, mergeSuggestion } from '@/lib/crm/nehnutelnosti-suggest';
import { loadSuggestions } from '@/lib/crm/nehnutelnosti-sources';
import { NEH_SELECT, locations, nehPortal, toFeedRow, type NehRaw } from '@/lib/crm/nehnutelnosti-feed';
import { cityParts, streetsOf, townById } from '@/lib/crm/nehnutelnosti-locations';

export const metadata: Metadata = { title: 'Údaje pre Nehnutelnosti.sk' };
export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const count = (n: number) => `${n} ${n === 1 ? 'pole' : n < 5 ? 'polia' : 'polí'}`;

export default async function NehnutelnostiAd({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; chyba?: string }> }) {
  const { id } = await params;
  const { ok, chyba } = await searchParams;
  if (!UUID.test(id)) notFound();
  const { supa, me } = await requireStaff('broker', 'admin');
  const { data } = await supa.from('crm_listings').select(NEH_SELECT).eq('id', id).maybeSingle();
  if (!data) notFound();
  const raw = data as unknown as NehRaw;
  if (me.role !== 'admin' && raw.broker_id !== me.id) notFound();
  const { ad, photos, broker } = toFeedRow(raw);
  const saved: NehData = ad.nehnutelnosti ?? {};
  const m = missingForNeh(ad, photos.length, broker, locations);
  const p = nehPortal(raw);
  const offered = ad.status === 'aktivny' || ad.status === 'rezervovany';
  // Návrh z toho, čo Rozia už má. Uloží sa až tlačidlom, uložené údaje majú prednosť.
  const suggestion = (await loadSuggestions(supa, [ad])).get(ad.id)!;
  const f = mergeSuggestion(ad, saved, suggestion, (t) => streetsOf(t).length > 0);
  const town = f.data.town_id ? townById(f.data.town_id) : null;
  const after = missingForNeh({ ...ad, ...f.ad, nehnutelnosti: f.data }, photos.length, broker, locations);

  return (
    <div>
      <p className="mb-2"><Link href={`/crm/inzeraty/${ad.id}/`} className="text-green-700 underline">← Inzerát</Link></p>
      <PageTitle lead={<>{ad.title} · {adPrice(ad)}</>}>Údaje pre Nehnutelnosti.sk</PageTitle>
      <Flash ok={ok} error={chyba} />
      <section aria-labelledby="stav-portalu" className="mb-6 rounded-2xl border border-subtle bg-white p-4 shadow-card">
        <h2 id="stav-portalu" className="text-lg font-semibold">{portalStateLabel('nehnutelnosti', p?.state as PortalState | undefined, p?.exported_at)}</h2>
        {p?.exported_at && <p className="text-muted">Portál inzerát naposledy prevzal {dateTime(p.exported_at)}.</p>}
        {!portalConnected('nehnutelnosti') && <p className="text-muted">Automatické odosielanie je zatiaľ vypnuté. Potvrdené inzeráty pôjdu na portál po jeho zapnutí.</p>}
        {missingCount(m) === 0 ? <p className="mt-2 text-success">Údaje sú úplné podľa pravidiel portálu.</p> : <>
          {f.proposed.length > 0 && <p className="mt-3 rounded-xl bg-green-50 px-4 py-3"><strong>Rozia predvyplnila {count(f.proposed.length)}.</strong> Pri každom je zdroj. Skontrolujte ich a uložte.</p>}
          {missingCount(after) > 0 && <div className="mt-3 rounded-xl bg-warning-bg px-4 py-3 text-warning"><p className="font-semibold">Doplňte ručne:</p><NehMissing id={ad.id} m={after} isAdmin={me.role === 'admin'} inForm /></div>}
        </>}
        <form action={setListingPortal} className="mt-3">
          <input type="hidden" name="id" value={ad.id} /><input type="hidden" name="portal" value="nehnutelnosti" /><input type="hidden" name="back" value="nehnutelnosti" />
          {p?.state === 'caka' || p?.state === 'chyba' ? <Button type="submit" name="action" value="zrusit" variant="secondary">Zrušiť zverejnenie</Button>
            : p?.state === 'zverejneny' ? null
            : <Button type="submit" name="action" value="potvrdit" disabled={missingCount(m) > 0 || !offered}>Potvrdiť zverejnenie</Button>}
          {!offered && <p className="mt-2 text-muted">Zverejniť sa dá inzerát v stave Aktívny alebo Rezervovaný.</p>}
        </form>
      </section>
      <div className="rounded-2xl border border-subtle bg-white p-4 shadow-card">
        <NehForm id={ad.id} propertyType={ad.property_type} data={f.data} adFill={f.ad} adMissing={AD_FILL.filter((k) => ad[k] == null)} from={f.from} notes={f.notes} town={town} parts={town ? cityParts(town.id) : []} streets={town ? streetsOf(town.id) : []} internalStreet={ad.street} />
      </div>
    </div>
  );
}
