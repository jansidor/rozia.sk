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
