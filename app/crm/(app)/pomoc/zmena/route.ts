import { after } from 'next/server';
import { revalidatePath } from 'next/cache';
import { requireStaff } from '@/lib/crm/session';
import { isSameOrigin } from '@/lib/crm/same-origin';
import { friendlyError } from '@/lib/crm/errors';
import { notifyMatches } from '@/lib/crm/match-notify';
import { AD_COLUMNS, type Ad } from '@/lib/crm/ads';
import { buildChange, isUuid, listingScope, type MandateRef, sanitizeChange } from '@/lib/crm/assistant-listings';
import { buildDeadline, buildEvent, buildTask, buildTaskDone, type ProposalKind } from '@/lib/crm/assistant-actions';

export const dynamic = 'force-dynamic';

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

const KINDS: ProposalKind[] = ['listing', 'task_add', 'task_done', 'event_add', 'deadline'];
const plain = (v: unknown): Record<string, string> => {
  const out: Record<string, string> = {};
  if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) if (typeof x === 'string' && k.length <= 20) out[k] = x.slice(0, 10_000);
  return out;
};

/**
 * Potvrdenie zmeny, ktorú navrhol AI pomocník (inzerát, úloha, udalosť, termín náboru). Vstup sa znova skontroluje a zapíše cez
 * databázové funkcie (save_listing, set_listing_status, add_crm_task, set_crm_task_done, save_crm_event, set_mandate_deadline),
 * ktoré vynucujú, že meniť smie len majiteľ alebo admin.
 */
export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) return json({ error: 'Neplatná požiadavka.' }, 403);
  const { supa } = await requireStaff('broker', 'admin');
  const body = (await request.json().catch(() => null)) as { kind?: unknown; id?: unknown; change?: unknown } | null;
  const kind = (body?.kind ?? 'listing') as ProposalKind;
  if (!KINDS.includes(kind)) return json({ error: 'Neplatná zmena.' }, 422);
  const fail = (error: string, status = 422) => json({ error }, status);

  if (kind === 'listing') {
    const change = sanitizeChange(body?.change);
    if (!isUuid(body?.id) || !change) return fail('Neplatná zmena.');
    const { data } = await supa.from('crm_listings').select(AD_COLUMNS).eq('id', body.id).maybeSingle();
    const ad = data as unknown as Ad | null;
    if (!ad) return fail('Inzerát neexistuje.', 404);
    const built = buildChange(ad, change);
    if ('error' in built) return fail(built.error);
    let mandate: MandateRef = null;
    if (ad.mandate_id) mandate = ((await supa.from('mandates').select('asking_price, status, anonymized_at').eq('id', ad.mandate_id).maybeSingle()).data as MandateRef) ?? null;
    const scope = listingScope(ad, built.status ?? ad.status, built.data, mandate);
    if (built.data) {
      const { error } = await supa.rpc('save_listing', { p_id: ad.id, p_data: built.data });
      if (error) return fail(friendlyError(error.message), 400);
    }
    if (built.status) {
      const { error } = await supa.rpc('set_listing_status', { p_id: ad.id, p_status: built.status });
      if (error) return fail(friendlyError(error.message), 400);
      if (built.status === 'aktivny') after(() => notifyMatches());
    }
    revalidatePath('/crm/inzeraty/');
    revalidatePath(`/crm/inzeraty/${ad.id}/`);
    return json({ ok: true, message: `Inzerát „${ad.title}“ je upravený. ${scope.hint}`, href: `/crm/inzeraty/${ad.id}/` });
  }

  const c = plain(body?.change);
  const done = (message: string, ...paths: string[]) => {
    revalidatePath('/crm', 'layout');
    for (const p of paths) revalidatePath(p);
    return json({ ok: true, message });
  };

  if (kind === 'task_add') {
    const built = buildTask(c);
    if ('error' in built) return fail(built.error);
    const { error } = await supa.rpc('add_crm_task', { p_title: c.title, p_due: built.change.due, p_note: built.change.note || null, p_time: built.change.time || null });
    if (error) return fail(friendlyError(error.message), 400);
    return done('Úloha je uložená.', '/crm/ulohy/');
  }
  if (kind === 'event_add') {
    const built = buildEvent(c);
    if ('error' in built) return fail(built.error);
    const k = built.change;
    const { error } = await supa.rpc('save_crm_event', {
      p_id: null, p_title: k.title, p_category: k.category, p_start: k.start, p_end: k.end,
      p_start_time: k.start_time || null, p_end_time: k.end_time || null, p_note: k.note || null,
    });
    if (error) return fail(friendlyError(error.message), 400);
    return done('Udalosť je v kalendári.', '/crm/kalendar/');
  }
  if (kind === 'task_done') {
    if (!isUuid(body?.id)) return fail('Neplatná zmena.');
    const { data } = await supa.from('crm_tasks').select('title, done_at').eq('id', body.id).maybeSingle();
    const t = data as { title: string; done_at: string | null } | null;
    if (!t) return fail('Úloha neexistuje.', 404);
    const built = buildTaskDone(t, { done: c.done !== '0' });
    if ('error' in built) return fail(built.error);
    const { error } = await supa.rpc('set_crm_task_done', { p_id: body.id, p_done: built.change.done === '1' });
    if (error) return fail(friendlyError(error.message), 400);
    return done(built.change.done === '1' ? 'Úloha je splnená.' : 'Úloha je znovu otvorená.', '/crm/ulohy/');
  }
  // deadline
  if (!isUuid(body?.id)) return fail('Neplatná zmena.');
  const { data } = await supa.from('mandates').select('title, mandate_deadlines(kind, due_date)').eq('id', body.id).maybeSingle();
  const m = data as unknown as { title: string; mandate_deadlines: { kind: string; due_date: string }[] | null } | null;
  if (!m) return fail('Nábor neexistuje.', 404);
  const current = c.kind === 'ine' ? null : ((m.mandate_deadlines ?? []).find((d) => d.kind === c.kind)?.due_date ?? null);
  const built = buildDeadline(m.title, current, c);
  if ('error' in built) return fail(built.error);
  const { error } = await supa.rpc('set_mandate_deadline', { p_mandate: body.id, p_kind: built.change.kind, p_date: built.change.date, p_label: built.change.label || null });
  if (error) return fail(friendlyError(error.message), 400);
  return done('Termín náboru je uložený.', '/crm/terminy/', '/crm/kalendar/');
}
