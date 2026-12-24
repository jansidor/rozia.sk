import 'server-only';
import * as webpush from 'web-push';
import { createClient } from '@supabase/supabase-js';
import { site } from '@/lib/site';
import type { PushPayload } from './push-payload';

/**
 * Odosielanie upozornení do telefónu (migrácia 0054). Kľúče VAPID sú vo Verceli (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY),
 * bez nich sa nič neodosiela a CRM funguje ďalej. Odosielanie nikdy nevyhodí chybu (nesmie zhodiť uloženie dopytu ani cron).
 * Zaniknuté predplatné (404, 410) sa zo zoznamu zmaže. Service worker nič neukladá do cache.
 */
export type PushKind = 'lead' | 'match' | 'morning' | 'dm' | 'announce' | 'chat';
/** `exceptStaffId`: komu sa nič nepošle (autor správy). */
export interface PushTarget { staffIds?: readonly string[]; roles?: readonly string[]; exceptStaffId?: string }

const KIND_COLUMN: Record<PushKind, string> = { lead: 'on_lead', match: 'on_match', morning: 'on_morning', dm: 'on_dm', announce: 'on_announce', chat: 'on_chat' };

export const pushPublicKey = (): string | null => process.env.VAPID_PUBLIC_KEY?.trim() || null;
const configured = (): boolean => Boolean(pushPublicKey() && process.env.VAPID_PRIVATE_KEY?.trim());

interface SubRow { id: string; staff_id: string; endpoint: string; p256dh: string; auth: string; staff: { role: string; active: boolean } | { role: string; active: boolean }[] | null }

export async function pushTo(kind: PushKind, target: PushTarget, payload: PushPayload, anyKind = false, ttl = 3600): Promise<number> {
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!configured() || !url || !key) return 0;
    if (target.staffIds && target.staffIds.length === 0) return 0;
    const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    let q = db.from('push_subscriptions').select('id, staff_id, endpoint, p256dh, auth, staff:staff(role, active)');
    // anyKind: skúšobné upozornenie ide na všetky zariadenia osoby bez ohľadu na zapnuté druhy.
    if (!anyKind) q = q.eq(KIND_COLUMN[kind], true);
    if (target.staffIds) q = q.in('staff_id', [...target.staffIds]);
    if (target.exceptStaffId) q = q.neq('staff_id', target.exceptStaffId);
    const { data, error } = await q.limit(200);
    if (error || !data) return 0;
    const rows = (data as unknown as SubRow[]).filter((r) => {
      const s = Array.isArray(r.staff) ? r.staff[0] : r.staff;
      return Boolean(s?.active) && (!target.roles || target.roles.includes(s?.role ?? ''));
    });
    if (rows.length === 0) return 0;
    webpush.setVapidDetails(process.env.VAPID_SUBJECT?.trim() || `mailto:${site.email}`, pushPublicKey() as string, process.env.VAPID_PRIVATE_KEY as string);
    const body = JSON.stringify(payload);
    const gone: string[] = [];
    let sent = 0;
    await Promise.all(rows.map(async (r) => {
      try {
        await webpush.sendNotification({ endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth } }, body, { TTL: ttl, urgency: 'high', timeout: 8000 });
        sent += 1;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) gone.push(r.id);
        else console.error(`[push] odoslanie zlyhalo (${code ?? 'sieť'})`);
      }
    }));
    if (gone.length > 0) await db.from('push_subscriptions').delete().in('id', gone);
    return sent;
  } catch {
    console.error('[push] neočakávaná chyba');
    return 0;
  }
}
