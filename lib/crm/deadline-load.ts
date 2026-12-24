import 'server-only';
import { cache } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { CalDeadline } from './calendar';
import { deadlineTitle, type DeadlineKind, type OpenDeadline } from './deadlines';

interface MandateRef { title: string; status: string; broker_id: string }
interface Raw { id: string; mandate_id: string; kind: DeadlineKind; due_date: string; label: string | null; mandates: MandateRef | MandateRef[] | null }

const one = (m: Raw['mandates']): MandateRef | null => (Array.isArray(m) ? (m[0] ?? null) : m);

async function load(supa: SupabaseClient, brokerId: string | null, from?: string, to?: string): Promise<Raw[]> {
  let q = supa.from('mandate_deadlines').select('id, mandate_id, kind, due_date, label, mandates!inner(title, status, broker_id)')
    .eq('mandates.status', 'aktivny').order('due_date').limit(1000);
  if (brokerId) q = q.eq('mandates.broker_id', brokerId);
  if (from) q = q.gte('due_date', from);
  if (to) q = q.lt('due_date', to);
  const { data, error } = await q;
  // Kým migrácia 0049 nebeží, vráti prázdny zoznam.
  return error ? [] : ((data ?? []) as unknown as Raw[]);
}

/**
 * Termíny aktívnych náborov makléra v rozsahu dátumov [from, to) pre Kalendár. Ukončené nábory (predané, nedohodnuté, archív) sa nezobrazujú.
 */
export async function loadMyDeadlines(supa: SupabaseClient, brokerId: string, from?: string, to?: string): Promise<CalDeadline[]> {
  return (await load(supa, brokerId, from, to)).map((r) => ({ id: r.id, mandate_id: r.mandate_id, due_date: r.due_date, title: deadlineTitle(r, one(r.mandates)?.title ?? null) }));
}

/** Otvorené termíny pre prehľad Termíny: makléra, alebo všetkých (brokerId null, len admin cez RLS). `before` je výlučne (RRRR-MM-DD). */
/** Cache platí len v rámci jednej požiadavky (menu aj stránka Prehľad ho volajú s rovnakými údajmi, dotaz tak ide raz). */
export const loadOpenDeadlines = cache(async (supa: SupabaseClient, brokerId: string | null, before?: string): Promise<(OpenDeadline & { brokerId: string })[]> => {
  const rows = await load(supa, brokerId, undefined, before);
  return rows.map((r) => ({ id: r.id, mandate_id: r.mandate_id, kind: r.kind, label: r.label, due_date: r.due_date, mandateTitle: one(r.mandates)?.title ?? 'Nábor', brokerId: one(r.mandates)?.broker_id ?? '' }));
});
