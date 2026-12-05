import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { LedgerRow } from './ledger';
import { inPeriod, type Period } from './statement';

export type LedgerRowWithMandate = LedgerRow & { mandate: { title: string } | { title: string }[] | null };

/**
 * Riadky denníka v mene prihláseného (RLS: maklér svoje, admin všetky), voliteľne len jeden maklér.
 * Vráti všetky riadky rozsahu (na zostatok) aj tie z obdobia (od najstaršieho).
 */
export async function loadLedger(supa: SupabaseClient, period: Period, brokerId: string | null) {
  let q = supa
    .from('commission_ledger')
    .select('id, at, mandate_id, broker_id, kind, gross, broker, company, payout, share, actor, note, mandate:mandates(title)')
    .order('at')
    .order('id')
    .limit(10000);
  if (brokerId) q = q.eq('broker_id', brokerId);
  const { data, error } = await q;
  const all = (data ?? []) as unknown as LedgerRowWithMandate[];
  return { all, rows: all.filter((r) => inPeriod(r.at, period)), error };
}
