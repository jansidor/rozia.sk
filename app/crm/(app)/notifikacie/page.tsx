import type { Metadata } from 'next';
import Link from '@/components/crm-link';
import { requireStaff } from '@/lib/crm/session';
import { Empty, Flash, PageTitle, dateTime } from '@/components/crm-ui';
import { Button } from '@/components/ui/button';
import { markNotificationsRead } from '@/app/crm/actions';

export const metadata: Metadata = { title: 'Notifikácie' };
export const dynamic = 'force-dynamic';

interface Notification { id: string; kind: string; title: string; link: string | null; created_at: string; read_at: string | null }

export default async function Notifications({ searchParams }: { searchParams: Promise<{ chyba?: string }> }) {
  const sp = await searchParams;
  const { supa } = await requireStaff('broker', 'admin', 'finance');
  const { data, error } = await supa
    .from('notifications').select('id, kind, title, link, created_at, read_at').order('created_at', { ascending: false }).limit(100);
  const list = (data ?? []) as Notification[];
  const unread = list.filter((n) => !n.read_at).length;

  return (
    <>
      <PageTitle lead="Upozornenia na dopyty, kroky obchodu, provízie, dobropisy a faktúry. Zobrazuje sa najnovších 100.">Notifikácie</PageTitle>
      <Flash error={sp.chyba ?? (error ? 'Notifikácie sa nepodarilo načítať.' : undefined)} />
      {unread > 0 && (
        <form action={markNotificationsRead} className="mb-4">
          <Button type="submit" variant="secondary">Označiť všetko ako prečítané ({unread})</Button>
        </form>
      )}
      {list.length === 0 ? <Empty>Zatiaľ nemáte žiadne upozornenia.</Empty> : (
        <ul className="space-y-2">
          {list.map((n) => (
            <li key={n.id} className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 shadow-card ${n.read_at ? 'border-subtle bg-white' : 'border-green-300 bg-green-50'}`}>
              <div className="min-w-0">
                <p className={n.read_at ? '' : 'font-semibold'}>
                  {n.link ? <Link href={n.link} className="underline-offset-4 hover:underline">{n.title}</Link> : n.title}
                </p>
                <p className="text-muted">{dateTime(n.created_at)}</p>
              </div>
              {!n.read_at && (
                <form action={markNotificationsRead}>
                  <input type="hidden" name="id" value={n.id} />
                  <Button type="submit" variant="quiet" size="sm">Prečítané</Button>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
