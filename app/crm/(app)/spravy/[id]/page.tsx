import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { requireStaff } from '@/lib/crm/session';
import { DirectThreadView } from '@/components/messages-views';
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
    .or(`and(sender_id.eq.${me.id},recipient_id.eq.${id}),and(sender_id.eq.${peer.id},recipient_id.eq.${me.id})`)
    .order('created_at', { ascending: false }).limit(PAGE);
  const rows = ((data ?? []) as DirectMessage[]).slice().reverse().map((m) => ({ id: m.id, author_id: m.sender_id, body: m.body, created_at: m.created_at, read_at: m.read_at }));
  return <DirectThreadView me={me} peer={peer} names={names} rows={rows} full={rows.length >= PAGE} />;
}
