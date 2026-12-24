'use server';

import { crmClient } from '@/lib/crm/session';
import { cleanDigest, normalizeRoute, scrubMessage } from '@/lib/crm/error-log';

/** Chyba vykresľovania v prehliadači (error.tsx). Zapíše sa len cesta bez id, očistený text a digest; pri chybe sa ticho nič nestane. */
export async function logBrowserError(route: string, message: string, digest?: string): Promise<void> {
  try {
    const supa = await crmClient();
    await supa.rpc('log_error', { p_route: normalizeRoute(route), p_message: scrubMessage(message), p_digest: cleanDigest(digest) });
  } catch {
    /* záznam je len doplnok */
  }
}
