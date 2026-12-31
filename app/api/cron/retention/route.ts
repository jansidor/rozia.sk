import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { handleRetention } from '@/lib/cron';
import { cronReporter } from '@/lib/crm/cron-log';

/**
 * Denná údržba databázy: anonymizácia archívu a neaktívnych leadov, mazanie starých dopytov z webu a auditu, čistenie surových udalostí.
 * Spúšťa ju Vercel Cron podľa vercel.json (GET s hlavičkou Authorization: Bearer CRON_SECRET). Adresa končí lomkou (trailingSlash).
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Zmaže z úložiska objekty zmazaných dokumentov náborov (fronta z migrácie 0029). Chyba tu denná údržba nezastaví. */
async function purgeFiles(db: SupabaseClient): Promise<number> {
  try {
    const { data, error } = await db.rpc('take_file_purge_batch', { p_limit: 100 });
    if (error || !Array.isArray(data) || data.length === 0) return 0;
    const rows = data as { id: number; bucket: string; path: string }[];
    const done: number[] = [];
    for (const bucket of new Set(rows.map((r) => r.bucket))) {
      const part = rows.filter((r) => r.bucket === bucket);
      const { error: rmError } = await db.storage.from(bucket).remove(part.map((r) => r.path));
      if (!rmError) done.push(...part.map((r) => r.id));
    }
    if (done.length > 0) await db.rpc('done_file_purge', { p_ids: done });
    return done.length;
  } catch {
    return 0;
  }
}

/**
 * Zmaže dočasné nahrania dokumentov (tmp/ v buckete náborov) staršie ako 24 hodín. Pri zapnutom šifrovaní tam krátko leží nezašifrovaná
 * kópia; bežne ju server zmaže hneď po spracovaní, toto je poistka pre prípad pádu alebo nedokončeného nahrávania. Chyba údržbu nezastaví.
 */
async function purgeTempUploads(db: SupabaseClient): Promise<number> {
  try {
    const bucket = db.storage.from('crm-mandate-files');
    const cutoff = Date.now() - 24 * 3600 * 1000;
    const { data: folders } = await bucket.list('tmp', { limit: 200 });
    const stale: string[] = [];
    for (const folder of folders ?? []) {
      const { data: files } = await bucket.list(`tmp/${folder.name}`, { limit: 200 });
      for (const f of files ?? []) if (f.created_at && Date.parse(f.created_at) < cutoff) stale.push(`tmp/${folder.name}/${f.name}`);
    }
    if (stale.length === 0) return 0;
    const { error } = await bucket.remove(stale);
    return error ? 0 : stale.length;
  } catch {
    return 0;
  }
}

/** Využitie úložiska (0095): od 70 % z 1 GB pošle adminom upozornenie. Kým migrácia nie je na produkcii, alebo pri chybe vráti null a údržba pokračuje. */
async function checkStorage(db: SupabaseClient): Promise<number | null> {
  try {
    const { data, error } = await db.rpc('check_storage_usage');
    return error || typeof data !== 'number' ? null : data;
  } catch {
    return null;
  }
}

export async function GET(request: Request): Promise<Response> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return handleRetention(request, {
    report: cronReporter('/api/cron/retention'),
    secret: url && key ? (process.env.CRON_SECRET ?? '') : '',
    run: async () => {
      if (!url || !key) throw new Error('not configured');
      const db = createClient(url, key, { auth: { persistSession: false } });
      const { data, error } = await db.rpc('run_retention');
      if (error) throw new Error('rpc failed');
      return { ...((data ?? {}) as Record<string, unknown>), files_purged: await purgeFiles(db), temp_uploads_purged: await purgeTempUploads(db), storage_percent: await checkStorage(db) };
    },
  });
}
