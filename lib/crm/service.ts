import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Servisný klient len pre pozvánky (auth.admin). Volá ho iba akcia, ktorá predtým overila rolu admina cez reláciu.
 * Zápis do tabuliek CRM ide vždy v mene prihláseného admina (RLS a funkcie s auditom), nie týmto klientom.
 */
export function authAdmin(): SupabaseClient['auth']['admin'] | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }).auth.admin;
}
