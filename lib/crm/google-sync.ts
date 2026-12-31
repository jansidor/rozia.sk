import 'server-only';
import { fetchAll } from './fetch-all';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { CalTask } from './calendar';
import { loadMyDeadlines } from './deadline-load';
import {
  accessToken, deleteEvent, desiredEvents, GoogleError, googleConfigured, insertEvent, patchEvent, planSync, type Mapped, type SourceKind, type SyncEvent,
} from './google-calendar';
import { openSecret } from './secret-box';

/** Najviac toľko zápisov do Google na jedného makléra a beh (zvyšok dobehne nabudúce), aby cron nepresiahol limit funkcie. */
const MAX_CALLS = 150;
const CONCURRENCY = 5;

export interface SyncResult { created: number; updated: number; removed: number; error: string | null }

export const serviceClient = (): SupabaseClient | null => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
};

async function inPool<T>(items: T[], fn: (x: T) => Promise<void>): Promise<void> {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, async () => {
    while (i < items.length) { const x = items[i++] as T; await fn(x); }
  }));
}

/** Zosúladí Google kalendár jedného makléra s Roziou. Nikdy nevyhodí chybu, výsledok (aj chyba) uloží do google_calendar_links. */
export async function syncStaff(db: SupabaseClient, staffId: string): Promise<SyncResult> {
  const result: SyncResult = { created: 0, updated: 0, removed: 0, error: null };
  const finish = async (error: string | null): Promise<SyncResult> => {
    result.error = error;
    await db.from('google_calendar_links').update({ last_sync_at: new Date().toISOString(), last_error: error }).eq('staff_id', staffId);
    return result;
  };
  try {
    if (!googleConfigured()) return await finish('Google kalendár nie je nastavený.');
    const { data: link } = await db.from('google_calendar_links').select('enc_token, calendar_id').eq('staff_id', staffId).maybeSingle();
    if (!link) return result;
    const refresh = openSecret(link.enc_token as string, staffId);
    const calendar = (link.calendar_id as string) || 'primary';
    let token: string;
    try { token = await accessToken(refresh); } catch (e) {
      const revoked = e instanceof GoogleError && (e.code === 'invalid_grant' || e.status === 400 || e.status === 401);
      return await finish(revoked ? 'Prístup ku kalendáru vypršal alebo bol zrušený. Pripojte kalendár znova.' : 'Google je dočasne nedostupný, skúsime znova.');
    }

    const { data: tasks } = await db.from('crm_tasks').select('id, title, note, due_date, due_time, done_at').eq('owner_id', staffId).is('done_at', null).not('due_date', 'is', null).limit(1000);
    const deadlines = await loadMyDeadlines(db, staffId);
    const { data: ev, error: evError } = await db.rpc('calendar_sync_events', { p_staff: staffId });
    // Kým migrácia 0078 nebeží, udalosti sa nesynchronizujú (úlohy a termíny áno), ale existujúce záznamy udalostí sa nezmažú.
    const events = evError ? null : ((ev ?? []) as SyncEvent[]);
    const { data: rows } = await fetchAll(() => db.from('google_calendar_events').select('source_kind, source_id, google_event_id, content_hash').eq('staff_id', staffId).order('source_kind').order('source_id'));
    const mapped: Mapped[] = (rows ?? []).filter((r) => events || r.source_kind !== 'event').map((r) => ({ kind: r.source_kind as SourceKind, id: r.source_id as string, googleId: r.google_event_id as string, hash: r.content_hash as string }));
    const plan = planSync(desiredEvents((tasks ?? []) as CalTask[], deadlines, events ?? []), mapped);

    let budget = MAX_CALLS;
    const take = <T,>(l: T[]): T[] => { const part = l.slice(0, Math.max(0, budget)); budget -= part.length; return part; };
    let failure: string | null = null;
    const guard = async (fn: () => Promise<void>): Promise<void> => {
      try { await fn(); } catch (e) { failure ??= e instanceof GoogleError && e.status === 403 ? 'Google odmietol zápis do kalendára (limit alebo oprávnenie).' : 'Časť udalostí sa nepodarilo zapísať, skúsime znova.'; }
    };
    // Zápis prepojenia musí vyjsť: ak by zlyhal, nová udalosť v Google by ostala bez záznamu a nabudúce by sa vytvorila znova (duplicita).
    // Preto sa v takom prípade práve vytvorená udalosť v Google hneď zmaže a chyba sa vyhodí (zápis sa zopakuje pri ďalšom behu).
    const save = async (kind: SourceKind, id: string, googleId: string, hash: string, created = false): Promise<void> => {
      const { error } = await db.from('google_calendar_events').upsert({ staff_id: staffId, source_kind: kind, source_id: id, google_event_id: googleId, content_hash: hash });
      if (!error) return;
      if (created) await deleteEvent(token, calendar, googleId).catch(() => undefined);
      throw new Error('mapping');
    };

    await inPool(take(plan.remove), (m) => guard(async () => {
      await deleteEvent(token, calendar, m.googleId);
      await db.from('google_calendar_events').delete().eq('staff_id', staffId).eq('source_kind', m.kind).eq('source_id', m.id);
      result.removed += 1;
    }));
    await inPool(take(plan.update), (u) => guard(async () => {
      const ok = await patchEvent(token, calendar, u.googleId, u.body);
      if (ok) await save(u.kind, u.id, u.googleId, u.hash);
      else await save(u.kind, u.id, await insertEvent(token, calendar, u.body), u.hash, true);
      result.updated += 1;
    }));
    await inPool(take(plan.create), (c) => guard(async () => {
      await save(c.kind, c.id, await insertEvent(token, calendar, c.body), c.hash, true);
      result.created += 1;
    }));
    return await finish(failure);
  } catch {
    console.error('[google-kalendar] neočakávaná chyba');
    return await finish('Synchronizácia zlyhala, skúsime znova.');
  }
}

/** Všetci pripojení makléri (cron). Vráti len počty, nikdy osobné údaje. */
export async function syncAll(): Promise<Record<string, unknown>> {
  const db = serviceClient();
  if (!db || !googleConfigured()) return { skipped: true };
  const { data } = await db.from('google_calendar_links').select('staff_id, staff:staff(active)').limit(500);
  const ids = (data ?? []).filter((r) => { const s = r.staff as { active: boolean } | { active: boolean }[] | null; return Boolean(Array.isArray(s) ? s[0]?.active : s?.active); }).map((r) => r.staff_id as string);
  let created = 0, updated = 0, removed = 0, errors = 0;
  for (const id of ids) {
    const r = await syncStaff(db, id);
    created += r.created; updated += r.updated; removed += r.removed; if (r.error) errors += 1;
  }
  return { staff: ids.length, created, updated, removed, errors };
}
