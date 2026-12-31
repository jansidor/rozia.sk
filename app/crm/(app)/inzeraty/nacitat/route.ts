import { requireStaff } from '@/lib/crm/session';
import { fetchAll } from '@/lib/crm/fetch-all';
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
  const { data, error } = await fetchAll(() => supa.from('crm_listings').select('source_id, status, broker_id, photos:crm_listing_photos(count)').eq('source', 'realitynb').order('created_at', { ascending: false }).order('id'));
  if (error) return reply(500, { error: friendlyError('') });
  const rows = (data ?? []) as unknown as { source_id: string; status: string; broker_id: string | null; photos: { count: number }[] }[];
  const done = new Set(rows
    .filter((r) => (r.photos[0]?.count ?? 0) > 0 || !['aktivny', 'rezervovany'].includes(r.status)).map((r) => r.source_id));
  // Naposledy načítaný inzerát mohol ostať bez časti fotiek (zatvorená stránka). Kým nemá makléra, prehliadač ich doplní.
  const last = rows[0] && !rows[0].broker_id && done.has(rows[0].source_id) ? rows[0].source_id : null;
  return reply(200, { total: items.length, items: items.filter((i) => !done.has(i.sourceId)), check: items.find((i) => i.sourceId === last) ?? null });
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
  const photos = detail.photos.slice(0, MAX_PHOTOS).map((path, i) => ({ path, position: i + 1 }));
  if (created) return reply(200, { id: created, photos });
  // Inzerát už je: údaje sa neprepíšu, doplnia sa len chýbajúce fotky, a to len kým nemá makléra (prerušené načítanie).
  const { data: row } = await supa.from('crm_listings').select('id, broker_id, photos:crm_listing_photos(position)').eq('source', 'realitynb').eq('source_id', sourceId).maybeSingle();
  const r = row as unknown as { id: string; broker_id: string | null; photos: { position: number }[] } | null;
  if (!r) return reply(409, { error: friendlyError('') });
  const have = new Set(r.photos.map((p) => p.position));
  return reply(200, { id: r.id, photos: r.broker_id && have.size > 0 ? [] : photos.filter((p) => !have.has(p.position)) });
}
