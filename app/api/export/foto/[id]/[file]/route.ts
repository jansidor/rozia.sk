import { downloadPrivateFile, exportClient } from '@/lib/crm/service';
import { AD_BUCKET } from '@/lib/crm/ads';
import { inFeed, type NehRaw } from '@/lib/crm/nehnutelnosti-feed';
import { feedKey, photoSignature, same } from '@/lib/crm/nehnutelnosti-key';

/** Fotka inzerátu pre portál: len podpísaná adresa a len kým je inzerát v súbore pre portál. Bucket ostáva súkromný. */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const none = () => new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } });

export async function GET(_request: Request, { params }: { params: Promise<{ id: string; file: string }> }): Promise<Response> {
  const { id, file } = await params;
  const key = feedKey();
  if (!key || !UUID.test(id) || !same(file, `${photoSignature(key, id)}.jpg`)) return none();
  const supa = exportClient();
  if (!supa) return none();
  const { data, error } = await supa.from('crm_listing_photos').select('storage_path, listing:crm_listings(status, portals:crm_listing_portals(portal, state, exported_at, confirmed_at))').eq('id', id).maybeSingle();
  if (error) return new Response('Unavailable', { status: 503, headers: { 'retry-after': '600' } });
  const row = data as unknown as { storage_path: string; listing: Pick<NehRaw, 'status' | 'portals'> | null } | null;
  if (!row?.listing || !inFeed(row.listing)) return none();
  const bytes = await downloadPrivateFile(AD_BUCKET, row.storage_path);
  if (!bytes) return new Response('Unavailable', { status: 503, headers: { 'retry-after': '600' } });
  return new Response(bytes as BodyInit, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=3600', 'x-robots-tag': 'noindex' } });
}
