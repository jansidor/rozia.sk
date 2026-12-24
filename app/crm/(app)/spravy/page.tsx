import type { Metadata } from 'next';
import { requireStaff } from '@/lib/crm/session';
import { MessagesView } from '@/components/messages-views';
import { loadGroupChat, loadNames } from '@/lib/crm/chat-load';

export const metadata: Metadata = { title: 'Správy' };
export const dynamic = 'force-dynamic';

export default async function Messages() {
  const { supa, me } = await requireStaff();
  const [{ people, names }, group] = await Promise.all([loadNames(supa, me), loadGroupChat(supa, 50)]);
  return <MessagesView me={me} people={people} names={names} group={group.messages} groupFull={group.full} />;
}
