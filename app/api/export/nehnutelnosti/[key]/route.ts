import { exportClient } from '@/lib/crm/service';
import { buildFeed } from '@/lib/crm/nehnutelnosti';
import { inFeed, loadNehRows, locations, photoUrlFor, toFeedRow } from '@/lib/crm/nehnutelnosti-feed';
import { feedKey, same } from '@/lib/crm/nehnutelnosti-key';

/**
 * Súbor s ponukou pre import Nehnutelnosti.sk (raz za 12 hodín si ho stiahne portál). Vypnuté, kým nie je NEHNUTELNOSTI_FEED_KEY:
 * vtedy adresa vracia 404 ako každá neexistujúca stránka. Pri chybe čítania 503, nikdy nie prázdny súbor.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' };

export async function GET(_request: Request, { params }: { params: Promise<{ key: string }> }): Promise<Response> {
  const key = feedKey();
  if (!key || !same((await params).key, key)) return new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } });
  const supa = exportClient();
  try {
    if (!supa) throw new Error('chýba servisný kľúč');
    const { feed, sent, skipped } = buildFeed((await loadNehRows(supa)).filter(inFeed).map(toFeedRow), locations, photoUrlFor(key));
    if (skipped.length > 0) console.warn(`[export:nehnutelnosti] vynechané neúplné: ${skipped.map((s) => s.id).join(', ')}`);
    if (sent.length > 0) {
      const { error } = await supa.rpc('mark_portal_exported', { p_portal: 'nehnutelnosti', p_ids: sent });
      if (error) console.error(`[export:nehnutelnosti] čas odovzdania: ${error.message}`);
    }
    return new Response(JSON.stringify(feed), { headers });
  } catch (e) {
    console.error(`[export:nehnutelnosti] ${e instanceof Error ? e.message : 'chyba'}`);
    return new Response('{"error":"unavailable"}', { status: 503, headers: { ...headers, 'retry-after': '600' } });
  }
}
