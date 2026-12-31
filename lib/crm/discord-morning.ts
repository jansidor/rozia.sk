import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { buildMorningDiscord, postDiscord, webhookUrl } from './discord';
import { logDiscordFailure } from './discord-log';
import { inDigest } from './deadline-mail';
import { isVisitTask } from './morning-push';
import { addDaysIso } from './tasks';

/** Ranný súhrn pre Discord (volá ho denný cron termínov): obhliadky dnes, končiace lehoty, nábory bez majiteľa. Bez webhooku nerobí nič. */
export async function sendMorningDiscord(today: string): Promise<{ posted: boolean }> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!webhookUrl() || !url || !key) return { posted: false };
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const [tasks, deadlines, unowned] = await Promise.all([
    db.from('crm_tasks').select('title, due_time').is('done_at', null).eq('due_date', today).limit(5000),
    db.from('mandate_deadlines').select('kind, due_date, mandates!inner(case_no, status)').eq('mandates.status', 'aktivny')
      .lt('due_date', addDaysIso(today, 4)).gte('due_date', addDaysIso(today, -14)).order('due_date').limit(500),
    db.from('mandates').select('id, clients!inner(is_placeholder)', { count: 'exact', head: true }).eq('status', 'aktivny').eq('clients.is_placeholder', true),
  ]);
  const visits = ((tasks.data ?? []) as { title: string; due_time: string | null }[]).filter(isVisitTask).length;
  const dl = ((deadlines.data ?? []) as unknown as { kind: string; due_date: string; mandates: { case_no: number | null } | { case_no: number | null }[] | null }[])
    .filter((d) => inDigest(d.due_date, today))
    .map((d) => ({ kind: d.kind, due: d.due_date, case_no: (Array.isArray(d.mandates) ? d.mandates[0] : d.mandates)?.case_no ?? null }));
  const payload = buildMorningDiscord({ visits, deadlines: dl, unowned: unowned.count ?? 0 }, today, process.env.NEXT_PUBLIC_SITE_URL ?? 'https://rozia.najbyvanie.sk');
  if (!payload) return { posted: false };
  const failure = await postDiscord(payload);
  if (failure) await logDiscordFailure('/api/cron/deadlines', failure);
  return { posted: failure === null };
}
