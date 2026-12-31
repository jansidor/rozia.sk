import { createClient } from '@supabase/supabase-js';
import { normalizeRoute, scrubMessage } from './error-log';

/** Zlyhanie dennej úlohy (cron) sa zapíše medzi pády (error_logs, 0080), aby ho admin videl v /crm/hlasenia/ a v zvončeku. Len cesta a očistený text. */
export function cronReporter(route: string): (message: string) => Promise<void> {
  return async (message) => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) return;
    const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    await db.rpc('log_error_system', { p_kind: 'server', p_route: normalizeRoute(route), p_message: scrubMessage(message), p_digest: null });
  };
}
