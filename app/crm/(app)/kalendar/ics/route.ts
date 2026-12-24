import { requireStaff } from '@/lib/crm/session';
import { buildIcs, type CalTask } from '@/lib/crm/calendar';
import { loadMyEvents } from '@/lib/crm/event-load';
import { loadMyDeadlines } from '@/lib/crm/deadline-load';

export const dynamic = 'force-dynamic';

/** Moje nesplnené úlohy s termínom, moje udalosti a termíny aktívnych náborov ako .ics na import do Google alebo Apple kalendára. Čítanie ide v mene používateľa (RLS). */
export async function GET(): Promise<Response> {
  const { supa, me } = await requireStaff('broker', 'admin');
  const { data, error } = await supa.from('crm_tasks').select('id, title, note, due_date, due_time, done_at').eq('owner_id', me.id).is('done_at', null).not('due_date', 'is', null).order('due_date').limit(1000);
  if (error) return new Response('Úlohy sa nepodarilo načítať.', { status: 500, headers: { 'cache-control': 'no-store' } });
  return new Response(buildIcs((data ?? []) as CalTask[], new Date(), await loadMyDeadlines(supa, me.id), { events: await loadMyEvents(supa) }), {
    headers: { 'content-type': 'text/calendar; charset=utf-8', 'content-disposition': 'attachment; filename="rozia-ulohy.ics"', 'cache-control': 'no-store' },
  });
}
