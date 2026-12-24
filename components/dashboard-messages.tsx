import Link from 'next/link';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Lock, MessageSquare } from 'lucide-react';
import { AnnouncementList } from '@/components/crm-announcements';
import { ChatPanel } from '@/components/crm-chat';
import { loadAnnouncements, loadGroupChat, loadNames } from '@/lib/crm/chat-load';
import { parseUnread } from '@/lib/crm/chat';

/**
 * Blok Oznamy a Spoločný chat na Prehľade. Na stránke je zabalený do Suspense, takže sa dotiahne až po hlavnom obsahu
 * (jeho dotazy Prehľad nespomaľujú). Súkromné správy sa tu nečítajú, ukáže sa len ich počet.
 */
export async function DashboardMessages({ supa, me }: { supa: SupabaseClient; me: { id: string; fullName: string; role: string } }) {
  const isAdmin = me.role === 'admin';
  const [ann, { names }, group, unread] = await Promise.all([
    loadAnnouncements(supa, me.id, isAdmin, 5),
    loadNames(supa, { id: me.id, fullName: me.fullName }),
    loadGroupChat(supa, 30),
    supa.rpc('chat_unread'),
  ]);
  const { dm } = parseUnread(unread.data);
  const shown = ann.items.slice(0, 3);
  return (
    <div className="mt-6 grid gap-6 xl:grid-cols-2">
      <section aria-labelledby="dash-oznamy" className="rounded-2xl border border-subtle bg-white p-5 shadow-card">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 id="dash-oznamy" className="text-xl font-semibold">Oznamy</h2>
          <Link href="/crm/oznamy/" className="inline-flex min-h-11 items-center font-semibold text-green-800 underline underline-offset-2">{isAdmin ? 'Napísať oznam a všetky' : 'Všetky oznamy'}</Link>
        </div>
        <AnnouncementList items={shown} {...(ann.readers ? { readers: ann.readers } : {})} isAdmin={isAdmin} compact />
      </section>
      <section aria-labelledby="dash-chat" className="rounded-2xl border border-subtle bg-white p-5 shadow-card">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 id="dash-chat" className="flex items-center gap-2 text-xl font-semibold"><MessageSquare aria-hidden className="size-5" /> Spoločný chat</h2>
          <Link href="/crm/spravy/" className="inline-flex min-h-11 items-center gap-1.5 font-semibold text-green-800 underline underline-offset-2">
            <Lock aria-hidden className="size-4" /> Súkromné správy{dm > 0 ? ` (${dm} nových)` : ''}
          </Link>
        </div>
        <ChatPanel mode="group" meId={me.id} isAdmin={isAdmin} names={names} initial={group.messages} initialFull={group.full} compact label="Spoločný chat" />
        <p className="mt-3 text-base text-muted">Nepíšte sem heslá ani rodné čísla. Chat vidia všetci kolegovia.</p>
      </section>
    </div>
  );
}

export function DashboardMessagesSkeleton() {
  return (
    <div aria-hidden className="mt-6 grid gap-6 xl:grid-cols-2">
      <div className="h-80 animate-pulse rounded-2xl border border-subtle bg-white/70" />
      <div className="h-80 animate-pulse rounded-2xl border border-subtle bg-white/70" />
    </div>
  );
}
