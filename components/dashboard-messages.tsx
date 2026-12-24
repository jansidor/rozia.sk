import type { SupabaseClient } from '@supabase/supabase-js';
import { DashboardChat } from '@/components/dashboard-chat';
import { loadGroupChat, loadNames } from '@/lib/crm/chat-load';

/**
 * Chat na Prehľade (je aj nástenkou). Na stránke je zabalený do Suspense, takže sa dotiahne až po hlavnom obsahu a Prehľad nespomalí.
 * Súkromné správy sa tu nečítajú, ukáže sa len počet neprečítaných pri kolegoch.
 */
export async function DashboardMessages({ supa, me }: { supa: SupabaseClient; me: { id: string; fullName: string; role: string } }) {
  const [{ people, names }, group] = await Promise.all([loadNames(supa, { id: me.id, fullName: me.fullName }), loadGroupChat(supa, 30)]);
  return <DashboardChat me={me} people={people} names={names} group={group.messages} groupFull={group.full} />;
}

export function DashboardMessagesSkeleton() {
  return <div aria-hidden className="min-h-[32rem] flex-1 animate-pulse rounded-2xl border border-subtle bg-white/70" />;
}
