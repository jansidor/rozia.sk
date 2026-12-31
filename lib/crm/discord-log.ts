import { createClient } from '@supabase/supabase-js';
import type { DiscordFailure } from './discord';

/** Neúspešné odoslanie na Discord sa zapíše medzi pády (error_logs, 0080), aby ho admin videl v /crm/hlasenia/. Len cesta a dôvod, nikdy adresa webhooku ani text správy. */
export async function logDiscordFailure(route: string, failure: DiscordFailure): Promise<void> {
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) return;
    const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    await db.rpc('log_error_system', { p_kind: 'server', p_route: route, p_message: `Discord: ${failure}`, p_digest: null });
  } catch { /* záznam nesmie spôsobiť ďalšiu chybu */ }
}
