import type { Metadata } from 'next';
import { requireStaff } from '@/lib/crm/session';
import { AnnouncementsView } from '@/components/messages-views';
import { loadAnnouncements } from '@/lib/crm/chat-load';

export const metadata: Metadata = { title: 'Oznamy' };
export const dynamic = 'force-dynamic';

export default async function Announcements() {
  const { supa, me } = await requireStaff();
  const { items, readers } = await loadAnnouncements(supa, me.id, me.role === 'admin', 50);
  return <AnnouncementsView me={me} items={items} readers={readers} />;
}
