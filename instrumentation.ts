import type { Instrumentation } from 'next';

/**
 * Chyby servera (stránka, akcia, route handler) sa zapíšu do error_logs (0080), aby ich admin videl v Rozii bez toho, že ich maklér nahlási.
 * Zapisuje sa len zovšeobecnená cesta route a očistený text; bez servisného kľúča sa nerobí nič. Chyba samotného záznamu nikdy nevyhodí.
 */
export const onRequestError: Instrumentation.onRequestError = async (err, _request, context) => {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) return;
    const { createClient } = await import('@supabase/supabase-js');
    const { normalizeRoute, scrubMessage, cleanDigest } = await import('./lib/crm/error-log');
    const digest = typeof err === 'object' && err !== null && 'digest' in err ? cleanDigest((err as { digest?: unknown }).digest) : null;
    const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    await db.rpc('log_error_system', {
      p_kind: 'server',
      p_route: normalizeRoute(context.routePath),
      p_message: `${context.routeType}: ${scrubMessage(err)}`.slice(0, 300),
      p_digest: digest,
    });
  } catch {
    /* záznam pádu nesmie sám spôsobiť ďalší pád */
  }
};
