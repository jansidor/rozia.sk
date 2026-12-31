import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Servisný klient len pre pozvánky (auth.admin) a podpísané odkazy na šablóny. Volá ho iba kód, ktorý predtým overil rolu cez reláciu.
 * Zápis do tabuliek CRM ide vždy v mene prihláseného admina (RLS a funkcie s auditom), nie týmto klientom.
 */
export function authAdmin(): SupabaseClient['auth']['admin'] | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }).auth.admin;
}

/**
 * Krátkodobý podpísaný odkaz na súbor šablóny v privátnom buckete. Volá sa až po overení roly (maklér, admin) a po načítaní
 * riadku šablóny v mene používateľa (RLS). Bucket nemá politiky pre anon ani authenticated, preto sa podpisuje servisným kľúčom.
 */
export async function templateSignedUrl(path: string, bucket: string, ttl: number, download: string): Promise<string | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await client.storage.from(bucket).createSignedUrl(path, ttl, { download });
  return error || !data ? null : data.signedUrl;
}

/** Krátka pamäťová cache šablón (3 MB súbor sa pri opakovanom generovaní nesťahuje zakaždým). Platí v rámci jednej inštancie, 2 minúty, najviac 6 súborov. */
const TEMPLATE_TTL_MS = 120_000;
const TEMPLATE_MAX = 6;
const templateCache = new Map<string, { at: number; bytes: Uint8Array }>();

/** Obsah súboru šablóny z privátneho bucketu (na vyplnenie zmluvy). Rovnaké podmienky ako pri podpísanom odkaze. Volajúci dostane kópiu, cache sa nemení. */
export async function templateBytes(path: string, bucket: string): Promise<Uint8Array | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  const cacheKey = `${bucket}/${path}`;
  const hit = templateCache.get(cacheKey);
  if (hit && Date.now() - hit.at < TEMPLATE_TTL_MS) return hit.bytes.slice();
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await client.storage.from(bucket).download(path);
  if (error || !data || data.size > 5 * 1024 * 1024) return null;
  const bytes = new Uint8Array(await data.arrayBuffer());
  if (templateCache.size >= TEMPLATE_MAX) templateCache.delete(templateCache.keys().next().value as string);
  templateCache.set(cacheKey, { at: Date.now(), bytes });
  return bytes.slice();
}

export type WebLeadKind = 'ocenenie' | 'kontakt' | 'kariera' | 'dopyt';
export interface WebLead {
  id: string; kind: WebLeadKind; name: string; phone: string | null; email: string | null; message: string | null;
  payload: Record<string, unknown>; marketing_consent: boolean; source_path: string | null; created_at: string;
}

/**
 * Dopyty z formulárov verejného webu (tabuľka leads, RLS bez politík = len servisný kľúč). Volá ju LEN stránka, ktorá predtým
 * overila rolu admin cez reláciu (requireStaff('admin')). Vráti null, ak server nemá servisný kľúč alebo čítanie zlyhalo.
 */
export async function webLeads(kind: WebLeadKind | null, limit = 200): Promise<WebLead[] | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  let q = client
    .from('leads')
    .select('id, kind, name, phone, email, message, payload, marketing_consent, source_path, created_at')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (kind) q = q.eq('kind', kind);
  const { data, error } = await q;
  if (error) {
    console.error(`[crm:dopyty] ${error.message}`);
    return null;
  }
  return data as WebLead[];
}

function storageClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Nahrá súbor do privátneho bucketu (len po kontrole roly a vlastníka v kóde, ktorý to volá). Nikdy neprepíše existujúci. */
export async function uploadPrivateFile(bucket: string, path: string, bytes: Uint8Array, contentType: string): Promise<boolean> {
  const client = storageClient();
  if (!client) return false;
  const { error } = await client.storage.from(bucket).upload(path, bytes, { contentType, upsert: false });
  return !error;
}

/** Jednorazový odkaz, ktorým prehliadač nahrá súbor priamo do privátneho bucketu (platí 2 hodiny, len na túto cestu). Volá sa až po kontrole roly a náboru. */
export async function signedUploadUrl(bucket: string, path: string): Promise<string | null> {
  const client = storageClient();
  if (!client) return null;
  const { data, error } = await client.storage.from(bucket).createSignedUploadUrl(path);
  return error || !data ? null : data.signedUrl;
}

/** Zmaže súbor z privátneho bucketu (napr. keď sa zápis do databázy nepodaril). */
export async function removePrivateFile(bucket: string, path: string): Promise<void> {
  await storageClient()?.storage.from(bucket).remove([path]);
}

/** Krátkodobé odkazy na viac súborov naraz (náhľady fotiek). Vráti mapu cesta → odkaz; chýbajúci súbor v nej nie je. */
export async function signedUrls(bucket: string, paths: string[], ttl = 3600): Promise<Map<string, string>> {
  const client = storageClient();
  const out = new Map<string, string>();
  if (!client || paths.length === 0) return out;
  const { data } = await client.storage.from(bucket).createSignedUrls(paths, ttl);
  for (const row of data ?? []) if (row.path && row.signedUrl) out.set(row.path, row.signedUrl);
  return out;
}

/** Obsah súboru z privátneho bucketu (po kontrole prístupu v kóde, ktorý to volá). */
export async function downloadPrivateFile(bucket: string, path: string): Promise<Uint8Array | null> {
  const client = storageClient();
  if (!client) return null;
  const { data, error } = await client.storage.from(bucket).download(path);
  return error || !data ? null : new Uint8Array(await data.arrayBuffer());
}

/** Servisný klient pre súbor na portál (app/api/export): volajúci najprv overí kľúč v adrese. */
export const exportClient = (): SupabaseClient | null => storageClient();
