import type { SupabaseClient } from '@supabase/supabase-js';
import { MessagesBoard } from '@/components/messages-views';
import { loadGroupChat, loadNames } from '@/lib/crm/chat-load';

/**
 * Chat na Prehľade (je aj nástenkou) so zoznamom kolegov na súkromné správy. Na stránke je zabalený do Suspense, takže sa dotiahne až po
 * hlavnom obsahu a Prehľad nespomalí. Súkromné správy sa tu nečítajú, ukáže sa len počet neprečítaných pri kolegoch.
 */
export async function DashboardMessages({ supa, me }: { supa: SupabaseClient; me: { id: string; fullName: string; role: string } }) {
  const [{ people, names }, group] = await Promise.all([loadNames(supa, { id: me.id, fullName: me.fullName }), loadGroupChat(supa, 30)]);
  return (
    <div className="mt-6">
      <MessagesBoard me={me} people={people} names={names} group={group.messages} groupFull={group.full} onDashboard />
    </div>
  );
}

export function DashboardMessagesSkeleton() {
  return <div aria-hidden className="mt-6 h-96 animate-pulse rounded-2xl border border-subtle bg-white/70" />;
}
