import type { Metadata } from 'next';
import Link from '@/components/crm-link';
import { notFound } from 'next/navigation';
import { Download } from 'lucide-react';
import { requireStaff } from '@/lib/crm/session';
import { signedUrls } from '@/lib/crm/service';
import { Flash, PageTitle, dateTime, one } from '@/components/crm-ui';
import { Button, buttonStyles } from '@/components/ui/button';
import { inputStyles } from '@/components/ui/field';
import { AdWebChange } from '@/components/ad-web-change';
import { AdForm } from '@/components/ad-form';
import { AdPhotoUpload } from '@/components/ad-photo-upload';
import { AdStatusBadge, portalStateLabel, type PortalRow } from '@/components/ad-status';
import { CopyButton } from '@/components/copy-button';
import { assignListing, changeListingPhoto, linkListingToMandate, setPhotoFlags, setListingPortal, setListingStatus } from '../../../listing-actions';
import { AD_BUCKET, AD_COLUMNS, AD_STATUS_LABEL, MAX_PHOTOS, PORTALS, adPrice, adValues, missingForPortal, portalText, thumbPath, type Ad, type AdStatus, type Portal } from '@/lib/crm/ads';
import { missingCount, missingForNeh } from '@/lib/crm/nehnutelnosti';
import { NEH_SELECT, locations, toFeedRow, type NehRaw } from '@/lib/crm/nehnutelnosti-feed';
import { propertyTypeLabel, transactionLabel } from '@/lib/crm/mandate';
import { site } from '@/lib/site';

export const metadata: Metadata = { title: 'Inzerát' };
export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const card = 'mb-6 scroll-mt-20 rounded-2xl border border-subtle bg-white p-4 shadow-card';

export default async function ListingDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; chyba?: string }> }) {
  const { id } = await params;
  const { ok, chyba } = await searchParams;
  if (!UUID.test(id)) notFound();
  const { supa, me } = await requireStaff('broker', 'admin');
  const isAdmin = me.role === 'admin';
  const [{ data }, { data: photoRows }, { data: portalRows }, { data: staffRows }, { data: mandateRows }, { data: nehRaw }] = await Promise.all([
    supa.from('crm_listings').select(`${AD_COLUMNS}, broker:staff(full_name)`).eq('id', id).maybeSingle(),
    supa.from('crm_listing_photos').select('id, storage_path, is_ai, is_visual').eq('listing_id', id).order('position').order('created_at').limit(MAX_PHOTOS),
    supa.from('crm_listing_portals').select('portal, state, external_url, views, views_at, last_error, confirmed_at, exported_at').eq('listing_id', id),
    isAdmin ? supa.from('staff').select('id, full_name').eq('active', true).in('role', ['broker', 'admin']).order('full_name').limit(200) : Promise.resolve({ data: null }),
    isAdmin ? supa.from('mandates').select('id, title, status, broker:staff(full_name), listing:crm_listings(id)').is('anonymized_at', null).order('title').limit(500) : Promise.resolve({ data: null }),
    supa.from('crm_listings').select(NEH_SELECT).eq('id', id).maybeSingle(),
  ]);
  if (!data) notFound();
  const ad = data as unknown as Ad & { broker: { full_name: string } | { full_name: string }[] | null };
  const brokerName = one(ad.broker)?.full_name ?? null;
  const canEdit = isAdmin || ad.broker_id === me.id;
  const photos = (photoRows ?? []) as { id: string; storage_path: string; is_ai: boolean; is_visual: boolean }[];
  const portals = new Map(((portalRows ?? []) as PortalRow[]).map((p) => [p.portal, p]));
  const urls = await signedUrls(AD_BUCKET, photos.flatMap((p) => [thumbPath(p.storage_path), p.storage_path]));
  const missing = missingForPortal(ad, photos.length);
  const neh = nehRaw ? toFeedRow(nehRaw as unknown as NehRaw) : null;
  const nehMissing = neh ? missingCount(missingForNeh(neh.ad, neh.photos.length, neh.broker, locations)) : 1;
  const offered = ad.status === 'aktivny' || ad.status === 'rezervovany';
  const contact = { name: brokerName, phone: site.phone, company: site.legal.companyName, ico: site.legal.ico };
  const left = !offered && [...portals.values()].some((p) => p.state === 'zverejneny');

  return (
    <div>
      <p className="mb-2"><Link href="/crm/inzeraty/" className="text-green-700 underline">← Inzeráty</Link></p>
      <PageTitle lead={<>{adPrice(ad)} · {brokerName ?? 'Bez makléra'} · upravený {dateTime(ad.updated_at)}</>}>{ad.title}</PageTitle>
      <Flash ok={ok} error={chyba} />
      <AdWebChange ad={ad} canEdit={canEdit} />
      {left && <p role="alert" className="mb-6 rounded-xl border border-warning bg-warning-bg px-4 py-3 text-warning">Inzerát už nie je v ponuke, ale na portáli je stále zverejnený. Stiahnite ho tam a označte to nižšie.</p>}

      <section className={card} aria-labelledby="stav">
        <div className="flex flex-wrap items-center gap-3">
          <h2 id="stav" className="text-lg font-semibold">Stav</h2>
          <AdStatusBadge status={ad.status} />
          {ad.mandate_id && canEdit && <Link href={`/crm/nabory/${ad.mandate_id}/`} className="text-green-700 underline">Otvoriť nábor</Link>}
          {ad.source_url && <a href={ad.source_url} target="_blank" rel="noopener noreferrer" className="text-green-700 underline">Ponuka na realitynb.sk</a>}
        </div>
        {canEdit && (
          <form action={setListingStatus} className="mt-3 flex flex-wrap items-end gap-3">
            <input type="hidden" name="id" value={ad.id} />
            <div><label htmlFor="status" className="mb-1.5 block text-base font-medium">Zmeniť stav</label>
              <select id="status" name="status" defaultValue={ad.status} className={inputStyles}>
                {(Object.keys(AD_STATUS_LABEL) as AdStatus[]).map((s) => <option key={s} value={s}>{AD_STATUS_LABEL[s]}</option>)}
              </select></div>
            <Button type="submit" variant="secondary">Uložiť stav</Button>
          </form>
        )}
        {isAdmin && !ad.mandate_id && (
          <form action={assignListing} className="mt-3 flex flex-wrap items-end gap-3">
            <input type="hidden" name="id" value={ad.id} />
            <div><label htmlFor="broker" className="mb-1.5 block text-base font-medium">Maklér inzerátu</label>
              <select id="broker" name="broker" required defaultValue={ad.broker_id ?? ''} className={inputStyles}>
                <option value="" disabled>Vyberte makléra</option>
                {((staffRows ?? []) as { id: string; full_name: string }[]).map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
              </select></div>
            <Button type="submit" variant="secondary">Priradiť</Button>
          </form>
        )}
        {isAdmin && !ad.mandate_id && (
          <form action={linkListingToMandate} className="mt-3 flex flex-wrap items-end gap-3">
            <input type="hidden" name="id" value={ad.id} />
            <div><label htmlFor="mandate" className="mb-1.5 block text-base font-medium">Prepojiť s náborom</label>
              <select id="mandate" name="mandate" required defaultValue="" className={inputStyles}>
                <option value="" disabled>Vyberte nábor</option>
                {((mandateRows ?? []) as unknown as { id: string; title: string; status: string; broker: { full_name: string } | { full_name: string }[] | null; listing: unknown[] | null }[])
                  .filter((m) => !m.listing || m.listing.length === 0)
                  .map((m) => <option key={m.id} value={m.id}>{m.title}{one(m.broker)?.full_name ? ` (${one(m.broker)?.full_name})` : ''}{m.status === 'aktivny' ? '' : ` – ${m.status}`}</option>)}
              </select></div>
            <Button type="submit" variant="secondary">Prepojiť</Button>
          </form>
        )}
        {!canEdit && <p className="mt-2 text-muted">Inzerát upravuje jeho maklér alebo admin.</p>}
      </section>

      <section id="fotky" className={card} aria-labelledby="fotky-h">
        <h2 id="fotky-h" className="text-lg font-semibold">Fotky ({photos.length})</h2>
        {photos.length === 0 ? <p className="mt-2 text-muted">Zatiaľ bez fotiek.</p> : (
          <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {photos.map((p, i) => (
              <li key={p.id} className="overflow-hidden rounded-xl border border-subtle">
                <a href={urls.get(p.storage_path)} target="_blank" rel="noopener noreferrer" className="relative block aspect-[3/2] bg-surface">
                  {/* eslint-disable-next-line @next/next/no-img-element -- krátkodobý podpísaný odkaz, náhľad je už zmenšený */}
                  <img src={urls.get(thumbPath(p.storage_path))} alt={`Fotka ${i + 1}`} loading="lazy" className="absolute inset-0 size-full object-cover" />
                  {i === 0 && <span className="absolute left-2 top-2 rounded-full bg-green-950 px-2.5 py-0.5 text-base font-semibold text-white">Hlavná</span>}
                </a>
                {(p.is_ai || p.is_visual) && <p className="px-3 pt-2 text-base font-medium">{[p.is_ai && 'Upravená AI', p.is_visual && 'Vizualizácia'].filter(Boolean).join(', ')}</p>}
                {canEdit && (
                  <details className="px-3">
                    <summary className="flex min-h-11 cursor-pointer items-center text-base text-green-700">Označiť fotku</summary>
                    <form action={setPhotoFlags} className="pb-2">
                      <input type="hidden" name="id" value={ad.id} /><input type="hidden" name="photo" value={p.id} />
                      <label className="flex min-h-11 items-center gap-2"><input type="checkbox" name="ai" value="1" defaultChecked={p.is_ai} className="size-5 shrink-0" /> Vytvorená alebo upravená AI</label>
                      <label className="flex min-h-11 items-center gap-2"><input type="checkbox" name="visual" value="1" defaultChecked={p.is_visual} className="size-5 shrink-0" /> Vizualizácia, nie skutočný stav</label>
                      <Button type="submit" variant="secondary" size="sm">Uložiť označenie</Button>
                    </form>
                  </details>
                )}
                {canEdit && (
                  <form action={changeListingPhoto} className="flex flex-wrap justify-between">
                    <input type="hidden" name="id" value={ad.id} /><input type="hidden" name="photo" value={p.id} />
                    {i > 0 ? <button name="action" value="hlavna" className="min-h-11 px-3 text-base text-green-700 underline-offset-4 hover:underline">Dať ako hlavnú</button> : <span />}
                    <button name="action" value="zmazat" aria-label={`Zmazať fotku ${i + 1}`} className="min-h-11 px-3 text-base text-danger underline-offset-4 hover:underline">Zmazať</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
        {canEdit && <AdPhotoUpload id={ad.id} free={MAX_PHOTOS - photos.length} />}
      </section>

      <section className={card} aria-labelledby="udaje">
        <h2 id="udaje" className="text-lg font-semibold">Údaje inzerátu</h2>
        {canEdit ? <AdForm id={ad.id} saved={adValues(ad)} /> : (
          <>
            <p className="mt-2 text-muted">{propertyTypeLabel(ad.property_type)}, {transactionLabel(ad.transaction).toLowerCase()}{ad.locality ? `, ${ad.locality}` : ''}</p>
            <p className="mt-3 whitespace-pre-wrap">{ad.description ?? 'Bez popisu.'}</p>
          </>
        )}
      </section>

      {canEdit && (
        <section id="portaly" className={card} aria-labelledby="portaly-h">
          <h2 id="portaly-h" className="text-lg font-semibold">Portály</h2>
          {missing.length > 0 && <p className="mt-2 rounded-xl bg-warning-bg px-4 py-3 text-warning">Pred zverejnením doplňte: {missing.join(', ')}.</p>}
          {!offered && missing.length === 0 && <p className="mt-2 text-muted">Zverejniť sa dá inzerát v stave Aktívny alebo Rezervovaný.</p>}
          <p className="mt-3">
            <a href={`/crm/inzeraty/${ad.id}/balik/`} download className={buttonStyles({ variant: 'secondary' })}><Download aria-hidden className="size-5" /> Stiahnuť balík (texty a fotky)</a>
          </p>
          <ul className="mt-4 grid gap-4 lg:grid-cols-2">
            {(Object.keys(PORTALS) as Portal[]).map((key) => {
              const p = portals.get(key);
              const meta = PORTALS[key];
              const hidden = <><input type="hidden" name="id" value={ad.id} /><input type="hidden" name="portal" value={key} /></>;
              return (
                <li key={key} className="rounded-xl border border-subtle p-4">
                  <h3 className="font-semibold">{meta.label}</h3>
                  <p className={p?.state === 'zverejneny' ? 'text-success' : p?.state === 'chyba' ? 'text-danger' : 'text-muted'}>{portalStateLabel(key, p?.state, p?.exported_at)}{p?.last_error ? `: ${p.last_error}` : ''}</p>
                  {p?.state === 'zverejneny' && p.external_url && <p><a href={p.external_url} target="_blank" rel="noopener noreferrer" className="text-green-700 underline">Otvoriť na portáli</a></p>}
                  {p?.views != null && <p className="tabular">Zobrazenia: <strong>{new Intl.NumberFormat('sk-SK').format(p.views)}</strong> <span className="text-muted">({dateTime(p.views_at)})</span></p>}
                  <p className="mt-1 text-base text-muted">{meta.note}</p>
                  {key === 'nehnutelnosti' && (
                    <p className="mt-2"><Link href={`/crm/inzeraty/${ad.id}/nehnutelnosti/`} className="font-semibold text-green-700 underline">Údaje pre portál</Link>{' '}
                      <span className={nehMissing > 0 ? 'text-warning' : 'text-success'}>{nehMissing > 0 ? `chýba: ${nehMissing}` : 'úplné'}</span></p>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <CopyButton text={portalText(ad, key, contact)} label="Kopírovať text" />
                    <form action={setListingPortal}>
                      {hidden}
                      {p?.state === 'caka' || p?.state === 'chyba' ? <Button type="submit" name="action" value="zrusit" variant="secondary" size="sm">Zrušiť zverejnenie</Button>
                        : p?.state === 'zverejneny' ? <Button type="submit" name="action" value="stiahnut" variant="secondary" size="sm">Už nie je na portáli</Button>
                        : <Button type="submit" name="action" value="potvrdit" size="sm" disabled={missing.length > 0 || !offered || (key === 'nehnutelnosti' && nehMissing > 0)}>Potvrdiť zverejnenie</Button>}
                    </form>
                  </div>
                  <form action={setListingPortal} className="mt-4 grid gap-3 border-t border-subtle pt-3">
                    {hidden}<input type="hidden" name="action" value="zapisat" />
                    <div><label htmlFor={`url-${key}`} className="mb-1.5 block text-base font-medium">Odkaz na inzerát na portáli</label>
                      <input id={`url-${key}`} name="url" type="url" required maxLength={500} defaultValue={p?.external_url ?? ''} placeholder="https://…" className={inputStyles} /></div>
                    <div><label htmlFor={`views-${key}`} className="mb-1.5 block text-base font-medium">Počet zobrazení (nepovinné)</label>
                      <input id={`views-${key}`} name="views" inputMode="numeric" className={inputStyles} /></div>
                    <Button type="submit" variant="secondary" size="sm" className="justify-self-start">Zapísať údaje z portálu</Button>
                  </form>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
