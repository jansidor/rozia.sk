import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { isFeedToken } from './calendar-url';
import { buildIcs, type CalDeadline, type CalTask } from './calendar';
import { deadlineTitle, type DeadlineKind } from './deadlines';

/**
 * .ics podľa kódu odberu, alebo null pre neplatný, vypnutý či vymenený kód alebo pri chybe.
 * Číta server so servisným kľúčom cez funkcie, ktoré vracia len názov a dátum (0056); poznámky úloh ani údaje klientov sa sem nedostanú.
 */
export async function loadFeedIcs(token: string, now: Date = new Date()): Promise<string | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || !isFeedToken(token)) return null;
  const supa = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const [tasks, deadlines] = await Promise.all([supa.rpc('calendar_feed_tasks', { p_token: token }), supa.rpc('calendar_feed_deadlines', { p_token: token })]);
  if (tasks.error || deadlines.error) {
    console.error(`[kalendar] ${tasks.error?.message ?? deadlines.error?.message}`);
    return null;
  }
  const t = (tasks.data ?? []) as { id: string; title: string; due_date: string; due_time: string | null }[];
  const d = (deadlines.data ?? []) as { id: string; kind: DeadlineKind; label: string | null; due_date: string; mandate_title: string | null }[];
  // Neexistujúci kód a prázdny kalendár sa nedajú rozlíšiť podľa dát, preto kontrola, že kód patrí niekomu, ide osobitne.
  if (t.length === 0 && d.length === 0 && !(await tokenExists(supa, token))) return null;
  const calTasks: CalTask[] = t.map((x) => ({ id: x.id, title: x.title, note: null, due_date: x.due_date, done_at: null, due_time: x.due_time }));
  const calDeadlines: CalDeadline[] = d.map((x) => ({ id: x.id, mandate_id: '', due_date: x.due_date, title: deadlineTitle(x, x.mandate_title) }));
  return buildIcs(calTasks, now, calDeadlines, { subscribe: true });
}

async function tokenExists(supa: SupabaseClient, token: string): Promise<boolean> {
  const { data } = await supa.from('calendar_feeds').select('staff_id').eq('token', token).maybeSingle();
  return Boolean(data);
}
