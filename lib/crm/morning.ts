import 'server-only';
import { fetchAll } from './fetch-all';
import { createClient } from '@supabase/supabase-js';
import { inDigest } from './deadline-mail';
import { pushTo } from './push';
import { isVisitTask, morningPush, type MorningCounts } from './morning-push';
import { addDaysIso } from './tasks';

/**
 * Ranný prehľad do telefónu (volá ho denný cron termínov). Pošle sa len maklérovi, ktorý má zapnuté upozornenia „ranný prehľad“
 * a niečo na dnes. Vráti identifikátory maklérov, ktorým upozornenie naozaj prišlo (denný e-mail s lehotami im potom už nejde, aby to nebolo dvakrát).
 */
export async function sendMorningPushes(today: string): Promise<{ brokers: number; sent: number; notified: Set<string> }> {
  const notified = new Set<string>();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return { brokers: 0, sent: 0, notified };
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  const { data: subs, error: subsError } = await db.from('push_subscriptions').select('staff_id, staff:staff!inner(role, active)').eq('on_morning', true).limit(500);
  if (subsError || !subs) return { brokers: 0, sent: 0, notified };
  const ids = [...new Set((subs as unknown as { staff_id: string; staff: { role: string; active: boolean } | { role: string; active: boolean }[] | null }[])
    .filter((r) => { const s = Array.isArray(r.staff) ? r.staff[0] : r.staff; return s?.active === true && s.role === 'broker'; })
    .map((r) => r.staff_id))];
  if (ids.length === 0) return { brokers: 0, sent: 0, notified };

  const threeDaysAgo = new Date(Date.now() - 3 * 86_400_000).toISOString();
  const [tasks, deadlines, leads] = await Promise.all([
    fetchAll(() => db.from('crm_tasks').select('owner_id, due_date, due_time, title').in('owner_id', ids).is('done_at', null).not('due_date', 'is', null).lte('due_date', today).order('id')),
    fetchAll(() => db.from('mandate_deadlines').select('due_date, mandates!inner(broker_id, status)').eq('mandates.status', 'aktivny').in('mandates.broker_id', ids)
      .lt('due_date', addDaysIso(today, 4)).gte('due_date', addDaysIso(today, -14)).order('id')),
    fetchAll(() => db.from('valuations').select('assigned_to').in('assigned_to', ids).eq('status', 'pridelene').gte('assigned_at', threeDaysAgo).order('id')),
  ]);
  if (tasks.error) throw new Error(tasks.error.message);
  if (deadlines.error) throw new Error(deadlines.error.message);

  const counts = new Map<string, MorningCounts>(ids.map((id) => [id, { visitsToday: 0, tasksToday: 0, tasksOverdue: 0, deadlines: 0, newLeads: 0 }]));
  for (const t of (tasks.data ?? []) as { owner_id: string; due_date: string; due_time: string | null; title: string }[]) {
    const c = counts.get(t.owner_id);
    if (!c) continue;
    if (t.due_date < today) c.tasksOverdue += 1;
    else if (isVisitTask(t)) c.visitsToday = (c.visitsToday ?? 0) + 1;
    else c.tasksToday += 1;
  }
  for (const d of (deadlines.data ?? []) as unknown as { due_date: string; mandates: { broker_id: string } | { broker_id: string }[] | null }[]) {
    const m = Array.isArray(d.mandates) ? d.mandates[0] : d.mandates;
    const c = m && counts.get(m.broker_id);
    if (c && inDigest(d.due_date, today)) c.deadlines += 1;
  }
  // Dopyty sa pridávajú len ak dotaz prešiel (chyba ich nesmie zhodiť ranné upozornenie).
  for (const l of (leads.data ?? []) as { assigned_to: string }[]) {
    const c = counts.get(l.assigned_to);
    if (c) c.newLeads += 1;
  }

  let sent = 0;
  await Promise.all(ids.map(async (id) => {
    const payload = morningPush(counts.get(id)!);
    if (!payload) return;
    const n = await pushTo('morning', { staffIds: [id] }, payload, false, 12 * 3600);
    if (n > 0) { sent += 1; notified.add(id); }
  }));
  return { brokers: ids.length, sent, notified };
}
