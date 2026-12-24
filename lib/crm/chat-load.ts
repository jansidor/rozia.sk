import type { SupabaseClient } from '@supabase/supabase-js';
import type { Announcement, ChatMessage, ChatPerson } from './chat';
import type { AnnounceItem, Reader } from '@/components/crm-announcements';

/** Načítanie pre stránky a blok na Prehľade. Všetko ide cez prihláseného používateľa (RLS). Súkromné správy sa tu nenačítavajú. */
export async function loadAnnouncements(supa: SupabaseClient, meId: string, isAdmin: boolean, limit: number): Promise<{ items: AnnounceItem[]; readers: Record<string, Reader[]> | undefined }> {
  const { data } = await supa.from('announcements').select('id, title, body, pinned, created_at, author_id').order('pinned', { ascending: false }).order('created_at', { ascending: false }).limit(limit);
  const rows = (data ?? []) as Announcement[];
  if (rows.length === 0) return { items: [], readers: undefined };
  const ids = rows.map((r) => r.id);
  const authorIds = [...new Set(rows.map((r) => r.author_id).filter((x): x is string => Boolean(x)))];
  const [reads, people, who] = await Promise.all([
    supa.from('announcement_reads').select('announcement_id').eq('staff_id', meId).in('announcement_id', ids),
    supa.rpc('chat_people'),
    isAdmin ? supa.rpc('announcement_readers', { p_ids: ids }) : Promise.resolve({ data: null }),
  ]);
  const readSet = new Set(((reads.data ?? []) as { announcement_id: string }[]).map((r) => r.announcement_id));
  const names = new Map(((people.data ?? []) as ChatPerson[]).map((p) => [p.id, p.full_name] as const));
  void authorIds;
  const items = rows.map((r): AnnounceItem => ({ id: r.id, title: r.title, body: r.body, pinned: r.pinned, created_at: r.created_at, author: (r.author_id && names.get(r.author_id)) || 'Manažér', read: readSet.has(r.id) }));
  let readers: Record<string, Reader[]> | undefined;
  if (isAdmin && who.data) {
    readers = {};
    for (const x of who.data as { announcement_id: string; full_name: string; read_at: string | null }[]) (readers[x.announcement_id] ??= []).push({ name: x.full_name, read_at: x.read_at });
  }
  return { items, readers };
}

/** Kolegovia (id → meno) vrátane mňa, na zobrazenie mien v chate. */
export async function loadNames(supa: SupabaseClient, me: { id: string; fullName: string }): Promise<{ people: ChatPerson[]; names: Record<string, string> }> {
  const { data } = await supa.rpc('chat_people');
  const people = (data ?? []) as ChatPerson[];
  const names: Record<string, string> = { [me.id]: me.fullName };
  for (const p of people) names[p.id] = p.full_name;
  return { people, names };
}

export async function loadGroupChat(supa: SupabaseClient, limit: number): Promise<{ messages: ChatMessage[]; full: boolean }> {
  const { data } = await supa.from('chat_messages').select('id, author_id, body, created_at').order('created_at', { ascending: false }).limit(limit);
  const rows = ((data ?? []) as ChatMessage[]).slice().reverse();
  return { messages: rows, full: rows.length >= limit };
}
