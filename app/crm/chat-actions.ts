'use server';

import { revalidatePath } from 'next/cache';
import { requireStaff } from '@/lib/crm/session';
import { friendlyError } from '@/lib/crm/errors';
import { ANNOUNCE_PUSH, CHAT_PUSH, DM_PUSH } from '@/lib/crm/push-payload';
import { pushTo } from '@/lib/crm/push';
import { announcementProblem, messageProblem, sensitiveWarning, type ChatMessage, type DirectMessage } from '@/lib/crm/chat';

/**
 * Oznamy, spoločný chat a súkromné správy (migrácia 0076). Všetko ide cez prihláseného používateľa, takže RLS rozhoduje, kto čo vidí.
 * Súkromné správy sa NIKDY nečítajú servisným kľúčom. Upozornenie do telefónu nenesie text správy (push-payload.ts).
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE = 50;

export interface SendResult { ok: boolean; error?: string; warn?: string; id?: string }
const fail = (error: string): SendResult => ({ ok: false, error });

/** Najnovších 50 správ spoločného chatu (od najstaršej). `windowFrom` = čas najstaršej z nich, kvôli odstráneniu zmazaných na klientovi. */
export async function pollChat(): Promise<{ messages: ChatMessage[]; windowFrom: string | null; full: boolean }> {
  const { supa } = await requireStaff();
  const { data } = await supa.from('chat_messages').select('id, author_id, body, created_at').order('created_at', { ascending: false }).limit(PAGE);
  const rows = ((data ?? []) as ChatMessage[]).slice().reverse();
  return { messages: rows, windowFrom: rows[0]?.created_at ?? null, full: rows.length >= PAGE };
}

/** Staršie správy spoločného chatu (história). */
export async function olderChat(before: string): Promise<{ messages: ChatMessage[]; full: boolean }> {
  const { supa } = await requireStaff();
  if (Number.isNaN(Date.parse(before))) return { messages: [], full: false };
  const { data } = await supa.from('chat_messages').select('id, author_id, body, created_at').lt('created_at', before).order('created_at', { ascending: false }).limit(PAGE);
  const rows = ((data ?? []) as ChatMessage[]).slice().reverse();
  return { messages: rows, full: rows.length >= PAGE };
}

export async function sendChat(body: string, confirmed: boolean): Promise<SendResult> {
  const text = String(body ?? '').trim();
  const problem = messageProblem(text);
  if (problem) return fail(problem);
  const warn = sensitiveWarning(text);
  if (warn && !confirmed) return { ok: false, warn };
  const { supa, me } = await requireStaff();
  const { data, error } = await supa.rpc('send_chat_message', { p_body: text });
  if (error) return fail(friendlyError(error.message));
  await pushTo('chat', { exceptStaffId: me.id }, CHAT_PUSH, false, 600);
  return { ok: true, id: typeof data === 'string' ? data : undefined };
}

export async function deleteChat(id: string): Promise<SendResult> {
  if (!UUID.test(String(id))) return fail('Správa neexistuje.');
  const { supa } = await requireStaff();
  const { error } = await supa.rpc('delete_chat_message', { p_id: id });
  return error ? fail(friendlyError(error.message)) : { ok: true };
}

export async function markChatRead(): Promise<void> {
  const { supa } = await requireStaff();
  await supa.rpc('mark_chat_read');
}

/** Rozhovor s jedným kolegom: najnovších 50 správ medzi nami dvoma (RLS pustí len moje). */
export async function pollDirect(peer: string): Promise<{ messages: DirectMessage[]; windowFrom: string | null; full: boolean }> {
  if (!UUID.test(String(peer))) return { messages: [], windowFrom: null, full: false };
  const { supa, me } = await requireStaff();
  const { data } = await supa.from('direct_messages').select('id, sender_id, recipient_id, body, created_at, read_at')
    .or(`and(sender_id.eq.${me.id},recipient_id.eq.${peer}),and(sender_id.eq.${peer},recipient_id.eq.${me.id})`)
    .order('created_at', { ascending: false }).limit(PAGE);
  const rows = ((data ?? []) as DirectMessage[]).slice().reverse();
  return { messages: rows, windowFrom: rows[0]?.created_at ?? null, full: rows.length >= PAGE };
}

export async function olderDirect(peer: string, before: string): Promise<{ messages: DirectMessage[]; full: boolean }> {
  if (!UUID.test(String(peer)) || Number.isNaN(Date.parse(before))) return { messages: [], full: false };
  const { supa, me } = await requireStaff();
  const { data } = await supa.from('direct_messages').select('id, sender_id, recipient_id, body, created_at, read_at')
    .or(`and(sender_id.eq.${me.id},recipient_id.eq.${peer}),and(sender_id.eq.${peer},recipient_id.eq.${me.id})`)
    .lt('created_at', before).order('created_at', { ascending: false }).limit(PAGE);
  const rows = ((data ?? []) as DirectMessage[]).slice().reverse();
  return { messages: rows, full: rows.length >= PAGE };
}

export async function sendDirect(peer: string, body: string, confirmed: boolean): Promise<SendResult> {
  if (!UUID.test(String(peer))) return fail('Kolega neexistuje.');
  const text = String(body ?? '').trim();
  const problem = messageProblem(text);
  if (problem) return fail(problem);
  const warn = sensitiveWarning(text);
  if (warn && !confirmed) return { ok: false, warn };
  const { supa } = await requireStaff();
  const { data, error } = await supa.rpc('send_direct_message', { p_to: peer, p_body: text });
  if (error) return fail(friendlyError(error.message));
  await pushTo('dm', { staffIds: [peer] }, DM_PUSH, false, 3600);
  return { ok: true, id: typeof data === 'string' ? data : undefined };
}

export async function deleteDirect(id: string): Promise<SendResult> {
  if (!UUID.test(String(id))) return fail('Správa neexistuje.');
  const { supa } = await requireStaff();
  const { error } = await supa.rpc('delete_direct_message', { p_id: id });
  return error ? fail(friendlyError(error.message)) : { ok: true };
}

export async function markDirectRead(peer: string): Promise<void> {
  if (!UUID.test(String(peer))) return;
  const { supa } = await requireStaff();
  await supa.rpc('mark_direct_read', { p_peer: peer });
}

// ───────── Oznamy ─────────
export interface AnnounceState { ok?: string; error?: string; warn?: string }

/** Nový oznam (len admin; kontrolu robí aj databáza). Po uložení príde ostatným upozornenie do telefónu (bez textu oznamu). */
export async function postAnnouncement(_prev: AnnounceState, data: FormData): Promise<AnnounceState> {
  const title = String(data.get('title') ?? '').trim();
  const body = String(data.get('body') ?? '').trim();
  const problem = announcementProblem(title, body);
  if (problem) return { error: problem };
  const warn = sensitiveWarning(`${title}\n${body}`);
  if (warn && data.get('confirm') !== '1') return { warn };
  const { supa, me } = await requireStaff('admin');
  const { error } = await supa.rpc('post_announcement', { p_title: title, p_body: body, p_pinned: data.get('pinned') === '1' });
  if (error) return { error: friendlyError(error.message) };
  await pushTo('announce', { exceptStaffId: me.id }, ANNOUNCE_PUSH, false, 24 * 3600);
  revalidatePath('/crm/oznamy/');
  revalidatePath('/crm/');
  return { ok: 'Oznam je zverejnený. Kolegom príde upozornenie.' };
}

export async function removeAnnouncement(data: FormData): Promise<void> {
  const id = String(data.get('id') ?? '');
  if (!UUID.test(id)) return;
  const { supa } = await requireStaff('admin');
  await supa.rpc('delete_announcement', { p_id: id });
  revalidatePath('/crm/oznamy/');
  revalidatePath('/crm/');
}

export async function readAnnouncements(ids: string[]): Promise<void> {
  const clean = (Array.isArray(ids) ? ids : []).filter((x) => UUID.test(String(x))).slice(0, 50);
  if (clean.length === 0) return;
  const { supa } = await requireStaff();
  await supa.rpc('mark_announcements_read', { p_ids: clean });
}
