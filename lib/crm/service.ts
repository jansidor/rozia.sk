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

/** Obsah súboru šablóny z privátneho bucketu (na vyplnenie zmluvy). Rovnaké podmienky ako pri podpísanom odkaze. */
export async function templateBytes(path: string, bucket: string): Promise<Uint8Array | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await client.storage.from(bucket).download(path);
  if (error || !data || data.size > 5 * 1024 * 1024) return null;
  return new Uint8Array(await data.arrayBuffer());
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

/** Zmaže súbor z privátneho bucketu (napr. keď sa zápis do databázy nepodaril). */
export async function removePrivateFile(bucket: string, path: string): Promise<void> {
  await storageClient()?.storage.from(bucket).remove([path]);
}
