import type { SupabaseClient } from '@supabase/supabase-js';
import type { ChatMessage, ChatPerson } from './chat';

/** Načítanie pre stránku Správy a blok na Prehľade. Všetko ide cez prihláseného používateľa (RLS). Súkromné správy sa tu nenačítavajú. */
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
