import { requireStaff } from '@/lib/crm/session';
import { buildFeed } from '@/lib/crm/nehnutelnosti';
import { loadNehRows, locations, photoUrlFor, toFeedRow } from '@/lib/crm/nehnutelnosti-feed';

export const dynamic = 'force-dynamic';

/** Vzorka súboru pre portál zo všetkých úplných inzerátov v ponuke (len admin, napr. na kontrolu s portálom). Nič sa neodosiela ani nemení. */
export async function GET(): Promise<Response> {
  const { supa } = await requireStaff('admin');
  try {
    const { feed } = buildFeed((await loadNehRows(supa)).map(toFeedRow), locations, photoUrlFor(null));
    return new Response(JSON.stringify(feed, null, 2), { headers: { 'content-type': 'application/json; charset=utf-8', 'content-disposition': 'attachment; filename="nehnutelnosti-vzorka.json"', 'cache-control': 'no-store' } });
  } catch {
    return new Response('Vzorku sa nepodarilo pripraviť. Skúste to znova.', { status: 503 });
  }
}
