import type { SupabaseClient } from '@supabase/supabase-js';
import { DashboardMessagesView } from '@/components/messages-views';
import { loadAnnouncements, loadGroupChat, loadNames } from '@/lib/crm/chat-load';
import { parseUnread } from '@/lib/crm/chat';

/**
 * Blok Oznamy a Spoločný chat na Prehľade. Na stránke je zabalený do Suspense, takže sa dotiahne až po hlavnom obsahu
 * (jeho dotazy Prehľad nespomaľujú). Súkromné správy sa tu nečítajú, ukáže sa len ich počet.
 */
export async function DashboardMessages({ supa, me }: { supa: SupabaseClient; me: { id: string; fullName: string; role: string } }) {
  const [ann, { names }, group, unread] = await Promise.all([
    loadAnnouncements(supa, me.id, me.role === 'admin', 5),
    loadNames(supa, { id: me.id, fullName: me.fullName }),
    loadGroupChat(supa, 30),
    supa.rpc('chat_unread'),
  ]);
  return <DashboardMessagesView me={me} items={ann.items} readers={ann.readers} names={names} group={group.messages} groupFull={group.full} unreadDm={parseUnread(unread.data).dm} />;
}

export function DashboardMessagesSkeleton() {
  return (
    <div aria-hidden className="mt-6 grid gap-6 xl:grid-cols-2">
      <div className="h-80 animate-pulse rounded-2xl border border-subtle bg-white/70" />
      <div className="h-80 animate-pulse rounded-2xl border border-subtle bg-white/70" />
    </div>
  );
}
