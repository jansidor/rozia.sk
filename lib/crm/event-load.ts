import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { CalEvent } from './calendar';

/** Udalosti v rozsahu [from, to) vrátane cudzích nesúkromných (súkromné cudzie databáza nevráti). */
export async function loadEvents(supa: SupabaseClient, from: string, to: string): Promise<{ events: CalEvent[]; failed: boolean }> {
  const { data, error } = await supa.rpc('crm_events_between', { p_from: from, p_to: to });
  // Kým migrácia 0077 nebeží, kalendár ukáže úlohy a termíny a udalosti sú prázdne.
  return { events: error ? [] : ((data ?? []) as CalEvent[]), failed: Boolean(error) };
}

/** Moje udalosti na export do .ics (rok dozadu a dopredu). */
export async function loadMyEvents(supa: SupabaseClient): Promise<CalEvent[]> {
  const now = Date.now(), d = (days: number) => new Date(now + days * 864e5).toISOString().slice(0, 10);
  return (await loadEvents(supa, d(-365), d(365))).events.filter((e) => e.mine);
}
