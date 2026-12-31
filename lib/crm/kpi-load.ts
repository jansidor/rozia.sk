import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchAll } from './fetch-all';
import type { KpiCommission, KpiMandate, KpiValuation } from './kpi';

export interface KpiData { mandates: KpiMandate[]; valuations: KpiValuation[]; commissions: KpiCommission[]; failed: boolean }

/** Načíta údaje pre KPI. RLS dá maklérovi len jeho riadky, adminovi všetky; filter robíme aj tu, aby sa nikomu nezamiešali cudzie. */
export async function loadKpiData(supa: SupabaseClient, me: { id: string; role: string }): Promise<KpiData> {
  const isAdmin = me.role === 'admin';
  const [m, v, c] = await Promise.all([
    fetchAll(() => supa.from('mandates').select('broker_id, status, created_at, closed_at, valuation_id').order('id')),
    fetchAll(() => supa.from('valuations').select('assigned_to, status, assigned_at').not('assigned_to', 'is', null).order('id')),
    fetchAll(() => supa.from('deal_commissions').select('broker_id, closed_at, gross, broker_amount, company_amount').order('mandate_id')),
  ]);
  const own = <T extends { broker_id?: string; assigned_to?: string | null }>(r: T) => isAdmin || (r.broker_id ?? r.assigned_to) === me.id;
  return {
    mandates: (m.data as unknown as KpiMandate[]).filter(own),
    valuations: (v.data as unknown as KpiValuation[]).filter(own),
    commissions: (c.data as unknown as KpiCommission[]).filter(own),
    failed: Boolean(m.error || v.error || c.error),
  };
}
