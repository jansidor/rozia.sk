import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { isShareToken, publicStatus, type PublicDealStatus } from './share';

/** Verejné načítanie stavu obchodu podľa kódu odkazu. Verejný kľúč, žiadna relácia: databáza vráti len krok a uzavretie. */
export async function loadPublicStatus(token: string): Promise<PublicDealStatus | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon || !isShareToken(token)) return null;
  const supa = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await supa.rpc('deal_status_by_token', { p_token: token });
  if (error) {
    console.error(`[stav] ${error.message}`);
    return null;
  }
  const row = Array.isArray(data) ? data[0] : data;
  return publicStatus(row as { step: unknown; closed: unknown; step_at: unknown } | undefined);
}
