import { createClient } from '@supabase/supabase-js';
import { fetchAll } from '@/lib/crm/fetch-all';
import { handleRetention } from '@/lib/cron';
import { cronReporter } from '@/lib/crm/cron-log';
import { AD_BUCKET, MAX_PHOTO_BYTES, MAX_THUMB_BYTES, thumbPath } from '@/lib/crm/ads';
import { fetchOffer } from '@/lib/crm/offer-fetch';
import { syncOffer, type KnownListing } from '@/lib/crm/offer-sync';
import { resizeOnServer } from '@/lib/crm/photo-server';
import { notifyMatches } from '@/lib/crm/match-notify';
import { removePrivateFile, uploadPrivateFile } from '@/lib/crm/service';

/**
 * Denná kontrola ponuky na realitynb.sk (Vercel Cron, vercel.json). Rovnaké overenie ako denná údržba (CRON_SECRET).
 * Zapisuje len cez funkcie z migrácie 0043, ktoré smie volať iba servisný kľúč.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/** Po tomto čase sa už nezačne ďalšia nová ponuka (jedna trvá najviac desiatky sekúnd). */
const BUDGET_MS = 180_000;

export async function GET(request: Request): Promise<Response> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const start = Date.now();
  return handleRetention(request, {
    report: cronReporter('/api/cron/offer'),
    secret: url && key ? (process.env.CRON_SECRET ?? '') : '',
    failure: 'offer_sync_failed',
    run: async () => {
      if (!url || !key) throw new Error('not configured');
      const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
      const rpc = async (fn: string, args: Record<string, unknown>) => {
        const { data, error } = await db.rpc(fn, args);
        if (error) throw new Error(`${fn}: ${error.message}`);
        return data as unknown;
      };
      const synced = await syncOffer({
        timeLeft: () => Date.now() - start < BUDGET_MS,
        html: async (path) => {
          const bytes = await fetchOffer(path, 'html');
          return bytes ? new TextDecoder().decode(bytes) : null;
        },
        known: async () => {
          const { data, error } = await fetchAll(() => db.from('crm_listings').select('id, source_id, status, web_status, broker_id, photos:crm_listing_photos(count)').eq('source', 'realitynb').order('id'));
          if (error) throw new Error(error.message);
          return ((data ?? []) as unknown as { id: string; source_id: string; status: string; web_status: string | null; broker_id: string | null; photos: { count: number }[] }[])
            .map((r): KnownListing => ({ id: r.id, sourceId: r.source_id, status: r.status, webStatus: r.web_status, brokerId: r.broker_id, photos: r.photos[0]?.count ?? 0 }));
        },
        insert: async (item, sourceUrl, detail) =>
          (await rpc('insert_web_listing', { p_source_id: item.sourceId, p_url: sourceUrl, p_status: item.status, p_data: detail.data })) as string | null,
        photo: async (id, path, position) => {
          const bytes = await fetchOffer(path, 'image');
          const r = bytes && (await resizeOnServer(bytes));
          if (!r || r.full.length > MAX_PHOTO_BYTES || r.thumb.length > MAX_THUMB_BYTES) return false;
          const file = `${id}/${crypto.randomUUID()}.jpg`;
          const saved = await Promise.all([uploadPrivateFile(AD_BUCKET, file, r.full, 'image/jpeg'), uploadPrivateFile(AD_BUCKET, thumbPath(file), r.thumb, 'image/jpeg')]);
          const { error } = saved.includes(false) ? { error: true } : await db.rpc('add_web_listing_photo', { p_id: id, p_path: file, p_position: position });
          if (error) await Promise.all([removePrivateFile(AD_BUCKET, file), removePrivateFile(AD_BUCKET, thumbPath(file))]);
          return !error;
        },
        sync: async (items, complete, added) => (await rpc('sync_web_listings', { p_items: items, p_complete: complete, p_new: added })) as { checked: number; changed: number },
      });
      // Nové ponuky z webu: upozorniť maklérov, ktorých klient hľadá niečo podobné (0054). Chyba kontrolu ponuky nezhodí.
      return { ...synced, matches: await notifyMatches() };
    },
  });
}
