import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, Lock } from 'lucide-react';
import { requireStaff } from '@/lib/crm/session';
import { PageTitle } from '@/components/crm-ui';
import { ChatPanel } from '@/components/crm-chat';
import { loadNames } from '@/lib/crm/chat-load';
import type { DirectMessage } from '@/lib/crm/chat';

export const metadata: Metadata = { title: 'Súkromné správy' };
export const dynamic = 'force-dynamic';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE = 50;

export default async function DirectThread({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const { supa, me } = await requireStaff();
  const { people, names } = await loadNames(supa, me);
  const peer = people.find((p) => p.id === id);
  if (!peer) notFound();
  // Správy medzi nami dvoma; RLS pustí len moje (iná dvojica by nevrátila nič).
  const { data } = await supa.from('direct_messages').select('id, sender_id, recipient_id, body, created_at, read_at')
    .or(`and(sender_id.eq.${me.id},recipient_id.eq.${id}),and(sender_id.eq.${id},recipient_id.eq.${me.id})`)
    .order('created_at', { ascending: false }).limit(PAGE);
  const rows = ((data ?? []) as DirectMessage[]).slice().reverse().map((m) => ({ id: m.id, author_id: m.sender_id, body: m.body, created_at: m.created_at, read_at: m.read_at }));
  return (
    <>
      <PageTitle lead={<span className="inline-flex items-center gap-1.5"><Lock aria-hidden className="size-4" /> Súkromné: túto konverzáciu vidíte len vy a {peer.full_name}. Nikto iný, ani admin.</span>}>{peer.full_name}</PageTitle>
      <p className="mb-3"><Link href="/crm/spravy/" className="inline-flex min-h-11 items-center gap-1.5 font-semibold text-green-800 underline underline-offset-2"><ArrowLeft aria-hidden className="size-4" /> Späť na správy</Link></p>
      <section aria-label={`Rozhovor s kolegom ${peer.full_name}`} className="max-w-3xl rounded-2xl border border-subtle bg-white p-4 shadow-card">
        <ChatPanel mode="direct" peerId={id} meId={me.id} isAdmin={false} names={names} initial={rows} initialFull={rows.length >= PAGE} label={`Rozhovor s ${peer.full_name}`} />
        <p className="mt-3 text-base text-muted">Nepíšte sem heslá ani rodné čísla. Správy nie sú šifrované od odosielateľa po príjemcu.</p>
      </section>
    </>
  );
}
