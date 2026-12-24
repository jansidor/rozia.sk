import type { Metadata } from 'next';
import { requireStaff } from '@/lib/crm/session';
import { PageTitle } from '@/components/crm-ui';
import { AnnouncementForm, AnnouncementList } from '@/components/crm-announcements';
import { loadAnnouncements } from '@/lib/crm/chat-load';

export const metadata: Metadata = { title: 'Oznamy' };
export const dynamic = 'force-dynamic';

export default async function Announcements() {
  const { supa, me } = await requireStaff();
  const isAdmin = me.role === 'admin';
  const { items, readers } = await loadAnnouncements(supa, me.id, isAdmin, 50);
  return (
    <>
      <PageTitle lead={isAdmin ? 'Oznamy píšete vy, čítajú ich všetci. Pri každom vidíte, kto ho už prečítal.' : 'Oznamy od manažérov. Nový oznam vidíte aj na Prehľade.'}>Oznamy</PageTitle>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <section aria-label="Zoznam oznamov"><AnnouncementList items={items} readers={readers} isAdmin={isAdmin} /></section>
        {isAdmin && <aside><AnnouncementForm /></aside>}
      </div>
    </>
  );
}
