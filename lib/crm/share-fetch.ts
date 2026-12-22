import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { isShareToken, publicStatus, type PublicDealStatus } from './share';

/** Načítanie stavu obchodu podľa kódu odkazu. Funkciu smie volať len servisný kľúč, takže ju z prehliadača nikto nezavolá; vráti len krok a uzavretie. */
export async function loadPublicStatus(token: string): Promise<PublicDealStatus | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || !isShareToken(token)) return null;
  const supa = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await supa.rpc('deal_status_by_token', { p_token: token });
  if (error) {
    console.error(`[stav] ${error.message}`);
    return null;
  }
  const row = Array.isArray(data) ? data[0] : data;
  return publicStatus(row as { step: unknown; closed: unknown; step_at: unknown } | undefined);
}
