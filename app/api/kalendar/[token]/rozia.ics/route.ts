import { loadFeedIcs } from '@/lib/crm/calendar-feed';

export const dynamic = 'force-dynamic';

/**
 * Odber kalendára makléra (adresa z Môj účet). Funguje bez prihlásenia, preto je kód dlhý a náhodný a dá sa vymeniť či vypnúť.
 * Neplatný, vymenený aj vypnutý kód dá rovnaké 404, nič sa o ňom nedá zistiť. Vo výstupe je len názov a dátum, žiadna poznámka.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }): Promise<Response> {
  const { token } = await params;
  const ics = await loadFeedIcs(token);
  const headers = { 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' };
  if (ics === null) return new Response('Odkaz neplatí.', { status: 404, headers: { ...headers, 'content-type': 'text/plain; charset=utf-8' } });
  return new Response(ics, { headers: { ...headers, 'content-type': 'text/calendar; charset=utf-8', 'content-disposition': 'inline; filename="rozia.ics"' } });
}
