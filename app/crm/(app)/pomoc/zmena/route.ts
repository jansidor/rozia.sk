import { after } from 'next/server';
import { revalidatePath } from 'next/cache';
import { requireStaff } from '@/lib/crm/session';
import { isSameOrigin } from '@/lib/crm/same-origin';
import { friendlyError } from '@/lib/crm/errors';
import { notifyMatches } from '@/lib/crm/match-notify';
import { AD_COLUMNS, type Ad } from '@/lib/crm/ads';
import { buildChange, isUuid, sanitizeChange } from '@/lib/crm/assistant-listings';

export const dynamic = 'force-dynamic';

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/** Potvrdenie zmeny inzerátu, ktorú navrhol AI pomocník. Zmena sa znova skontroluje a zapíše cez save_listing a set_listing_status (oprávnenia vynucuje databáza). */
export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) return json({ error: 'Neplatná požiadavka.' }, 403);
  const { supa } = await requireStaff('broker', 'admin');
  const body = (await request.json().catch(() => null)) as { id?: unknown; change?: unknown } | null;
  const change = sanitizeChange(body?.change);
  if (!isUuid(body?.id) || !change) return json({ error: 'Neplatná zmena.' }, 422);
  const { data } = await supa.from('crm_listings').select(AD_COLUMNS).eq('id', body.id).maybeSingle();
  const ad = data as unknown as Ad | null;
  if (!ad) return json({ error: 'Inzerát neexistuje.' }, 404);
  const built = buildChange(ad, change);
  if ('error' in built) return json({ error: built.error }, 422);
  if (built.data) {
    const { error } = await supa.rpc('save_listing', { p_id: ad.id, p_data: built.data });
    if (error) return json({ error: friendlyError(error.message) }, 400);
  }
  if (built.status) {
    const { error } = await supa.rpc('set_listing_status', { p_id: ad.id, p_status: built.status });
    if (error) return json({ error: friendlyError(error.message) }, 400);
    if (built.status === 'aktivny') after(() => notifyMatches());
  }
  revalidatePath('/crm/inzeraty/');
  revalidatePath(`/crm/inzeraty/${ad.id}/`);
  return json({ ok: true, message: `Inzerát „${ad.title}“ je upravený.` });
}
