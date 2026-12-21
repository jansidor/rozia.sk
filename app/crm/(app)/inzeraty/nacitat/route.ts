import { requireStaff } from '@/lib/crm/session';
import { friendlyError } from '@/lib/crm/errors';
import { isSameOrigin } from '@/lib/crm/same-origin';
import { OFFER_ORIGIN, isOfferPath, parseOfferDetail, parseOfferList } from '@/lib/crm/web-offer';
import { fetchOffer } from '@/lib/crm/offer-fetch';
import { MAX_PHOTOS, isAdStatus } from '@/lib/crm/ads';
import { isPropertyType } from '@/lib/crm/mandate';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const reply = (status: number, body: Record<string, unknown>) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

/** Zoznam ponúk z webu kancelárie, ktoré v Rozii ešte nie sú (alebo sa im nestihli načítať fotky). Len admin. */
export async function GET(): Promise<Response> {
  const { supa } = await requireStaff('admin');
  const html = await fetchOffer('/', 'html');
  const items = html ? parseOfferList(new TextDecoder().decode(html)) : [];
  if (items.length === 0) return reply(502, { error: 'Ponuku z realitynb.sk sa nepodarilo načítať.' });
  const { data, error } = await supa.from('crm_listings').select('source_id, status, photos:crm_listing_photos(count)').eq('source', 'realitynb').limit(2000);
  if (error) return reply(500, { error: friendlyError('') });
  const done = new Set(((data ?? []) as unknown as { source_id: string; status: string; photos: { count: number }[] }[])
    .filter((r) => (r.photos[0]?.count ?? 0) > 0 || !['aktivny', 'rezervovany'].includes(r.status)).map((r) => r.source_id));
  return reply(200, { total: items.length, items: items.filter((i) => !done.has(i.sourceId)) });
}

/** Načíta jednu ponuku. Vráti id inzerátu a cesty k fotkám, ktoré prehliadač stiahne, zmenší a nahrá. */
export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) return reply(403, { error: 'Neplatná požiadavka.' });
  const { supa } = await requireStaff('admin');
  const b = (await request.json().catch(() => null)) as { path?: unknown; status?: unknown; propertyType?: unknown } | null;
  if (!b || !isOfferPath(b.path) || !isAdStatus(b.status) || (b.propertyType !== null && !isPropertyType(b.propertyType))) return reply(400, { error: friendlyError('') });
  const sourceId = b.path.split('/')[2]!;
  const html = await fetchOffer(b.path, 'html');
  const detail = html ? parseOfferDetail(new TextDecoder().decode(html), { sourceId, propertyType: b.propertyType }) : null;
  if (!detail) return reply(502, { error: 'Stránku ponuky sa nepodarilo prečítať.' });

  const { data: created, error } = await supa.rpc('import_listing', { p_source_id: sourceId, p_url: `${OFFER_ORIGIN}${b.path}`, p_status: b.status, p_data: detail.data });
  if (error) return reply(409, { error: friendlyError(error.message) });
  let id = created as string | null;
  if (!id) {
    // Inzerát už je: fotky sa doplnia len vtedy, keď nemá žiadnu (prerušené načítanie).
    const { data: row } = await supa.from('crm_listings').select('id, photos:crm_listing_photos(count)').eq('source', 'realitynb').eq('source_id', sourceId).maybeSingle();
    const r = row as unknown as { id: string; photos: { count: number }[] } | null;
    if (!r || (r.photos[0]?.count ?? 0) > 0) return reply(200, { id: r?.id ?? null, photos: [] });
    id = r.id;
  }
  return reply(200, { id, photos: detail.photos.slice(0, MAX_PHOTOS) });
}
