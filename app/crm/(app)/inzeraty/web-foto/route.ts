import { requireStaff } from '@/lib/crm/session';
import { isOfferPhotoPath } from '@/lib/crm/web-offer';
import { fetchOffer } from '@/lib/crm/offer-fetch';
import { detectFileType } from '@/lib/crm/legal';

export const dynamic = 'force-dynamic';

/** Fotka z webu kancelárie pre načítanie ponuky (prehliadač ju zmenší). Len admin a len cesty k fotkám ponúk, nie všeobecný proxy. */
export async function GET(request: Request): Promise<Response> {
  await requireStaff('admin');
  const path = new URL(request.url).searchParams.get('cesta');
  if (!isOfferPhotoPath(path)) return new Response('Neplatná cesta.', { status: 400 });
  const bytes = await fetchOffer(path, 'image');
  if (!bytes) return new Response('Fotku sa nepodarilo načítať.', { status: 502 });
  const webp = bytes.length > 12 && String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP';
  const type = detectFileType(bytes);
  const mime = webp ? 'image/webp' : type?.ext === 'jpg' || type?.ext === 'png' ? type.mime : null;
  if (!mime) return new Response('Neplatná fotka.', { status: 502 });
  return new Response(new Blob([bytes as Uint8Array<ArrayBuffer>]), { headers: { 'content-type': mime, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
}
