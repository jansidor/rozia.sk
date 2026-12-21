import 'server-only';
import { OFFER_ORIGIN } from './web-offer';

const LIMIT = { html: 3 * 1024 * 1024, image: 12 * 1024 * 1024 } as const;

/** Stiahne stránku alebo fotku z webu kancelárie. Cesta musí byť vopred overená (isOfferPath, isOfferPhotoPath), presmerovanie sa nenasleduje. */
export async function fetchOffer(path: string, kind: keyof typeof LIMIT): Promise<Uint8Array | null> {
  try {
    const url = new URL(path, OFFER_ORIGIN);
    if (url.origin !== OFFER_ORIGIN) return null;
    const res = await fetch(url, { redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(20_000), headers: { 'user-agent': 'RoziaCRM/1.0' } });
    const type = res.headers.get('content-type') ?? '';
    if (!res.ok || !type.startsWith(kind === 'html' ? 'text/html' : 'image/')) return null;
    if (Number(res.headers.get('content-length') ?? 0) > LIMIT[kind]) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    return bytes.length <= LIMIT[kind] ? bytes : null;
  } catch {
    return null;
  }
}
