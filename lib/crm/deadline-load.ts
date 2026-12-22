import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { CalDeadline } from './calendar';
import { deadlineTitle, type DeadlineKind } from './deadlines';

interface Raw { id: string; mandate_id: string; kind: DeadlineKind; due_date: string; label: string | null; mandates: { title: string; status: string; broker_id: string } | { title: string; status: string; broker_id: string }[] | null }

/**
 * Termíny nábor(ov) makléra v rozsahu dátumov [from, to). Maklér vidí len termíny svojich náborov, admin pri „Moje“ tiež len tie, kde je maklérom.
 * Ukončené nábory (predané, nedohodnuté, archív) sa nezobrazujú. Kým migrácia 0049 nebeží, vráti prázdny zoznam.
 */
export async function loadMyDeadlines(supa: SupabaseClient, brokerId: string, from?: string, to?: string): Promise<CalDeadline[]> {
  let q = supa.from('mandate_deadlines').select('id, mandate_id, kind, due_date, label, mandates!inner(title, status, broker_id)')
    .eq('mandates.broker_id', brokerId).eq('mandates.status', 'aktivny').order('due_date').limit(500);
  if (from) q = q.gte('due_date', from);
  if (to) q = q.lt('due_date', to);
  const { data, error } = await q;
  if (error) return [];
  return ((data ?? []) as unknown as Raw[]).map((r) => {
    const m = Array.isArray(r.mandates) ? r.mandates[0] : r.mandates;
    return { id: r.id, mandate_id: r.mandate_id, due_date: r.due_date, title: deadlineTitle(r, m?.title ?? null) };
  });
}
