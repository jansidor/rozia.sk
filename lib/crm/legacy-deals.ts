import type { SupabaseClient } from '@supabase/supabase-js';

export type LegacyDeal = {
  id: string;
  kind: 'provizia' | 'mentorstvo' | 'bonus_pobocky' | 'bonus_regionu' | 'ine';
  title: string | null;
  amount: number;
  share: number | null;
  sale_count: number;
  closed_at: string;
  mandate_id: string | null;
};

export const LEGACY_KIND_LABEL: Record<LegacyDeal['kind'], string> = {
  provizia: 'Provízia',
  mentorstvo: 'Mentorstvo',
  bonus_pobocky: 'Bonus pobočky',
  bonus_regionu: 'Bonus regiónu',
  ine: 'Iné',
};

/** História ukončených obchodov zo starého CRM (len na čítanie, RLS: maklér svoje, admin všetky). Nepočíta sa do úrovní ani výplat. */
export async function loadLegacyDeals(supa: SupabaseClient, brokerId: string): Promise<LegacyDeal[]> {
  const { data } = await supa
    .from('legacy_deals')
    .select('id, kind, title, amount, share, sale_count, closed_at, mandate_id')
    .eq('broker_id', brokerId)
    .order('closed_at', { ascending: false })
    .order('id');
  return ((data ?? []) as Array<Omit<LegacyDeal, 'amount' | 'share' | 'sale_count'> & { amount: number | string; share: number | string | null; sale_count: number | string }>).map((r) => ({
    ...r,
    amount: Number(r.amount),
    share: r.share == null ? null : Number(r.share),
    sale_count: Number(r.sale_count),
  }));
}
