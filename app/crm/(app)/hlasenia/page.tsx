import type { Metadata } from 'next';
import Link from 'next/link';
import { requireStaff } from '@/lib/crm/session';
import { Empty, Flash, PageTitle, dateTime } from '@/components/crm-ui';
import { Button } from '@/components/ui/button';
import { resolveIssue } from '@/app/crm/actions';

export const metadata: Metadata = { title: 'Hlásenia problémov' };
export const dynamic = 'force-dynamic';

interface Report {
  id: string; page: string; message: string; status: 'novy' | 'vyriesene'; created_at: string; resolved_at: string | null;
  reporter: { full_name: string } | { full_name: string }[] | null;
}

export default async function Issues({ searchParams }: { searchParams: Promise<{ chyba?: string; vsetky?: string }> }) {
  const sp = await searchParams;
  const { supa } = await requireStaff('admin');
  const all = sp.vsetky === '1';
  let q = supa.from('issue_reports').select('id, page, message, status, created_at, resolved_at, reporter:staff!issue_reports_staff_id_fkey(full_name)').order('created_at', { ascending: false }).limit(100);
  if (!all) q = q.eq('status', 'novy');
  const { data, error } = await q;
  const list = (data ?? []) as unknown as Report[];
  const name = (r: Report) => (Array.isArray(r.reporter) ? r.reporter[0] : r.reporter)?.full_name ?? 'Neznámy';

  return (
    <>
      <PageTitle lead="Hlásenia, ktoré makléri poslali tlačidlom „Nahlásiť problém“. Zobrazuje sa najnovších 100.">Hlásenia problémov</PageTitle>
      <Flash error={sp.chyba ?? (error ? 'Hlásenia sa nepodarilo načítať.' : undefined)} />
      <p className="mb-4">
        <Link href={all ? '/crm/hlasenia/' : '/crm/hlasenia/?vsetky=1'} className="font-semibold text-green-700 underline-offset-4 hover:underline">{all ? 'Zobraziť len nevyriešené' : 'Zobraziť aj vyriešené'}</Link>
      </p>
      {list.length === 0 ? <Empty>{all ? 'Zatiaľ žiadne hlásenia.' : 'Žiadne nevyriešené hlásenia.'}</Empty> : (
        <ul className="space-y-3">
          {list.map((r) => (
            <li key={r.id} className={`rounded-2xl border bg-white p-4 shadow-card ${r.status === 'novy' ? 'border-green-300' : 'border-subtle'}`}>
              <p className="font-semibold">{name(r)} <span className="font-normal text-muted">· {dateTime(r.created_at)}</span></p>
              <p className="mt-1"><Link href={r.page} className="text-green-700 underline-offset-4 hover:underline">{r.page}</Link></p>
              <p className="mt-2 whitespace-pre-wrap">{r.message}</p>
              <form action={resolveIssue} className="mt-3">
                <input type="hidden" name="id" value={r.id} />
                <input type="hidden" name="resolved" value={r.status === 'novy' ? '1' : '0'} />
                <Button type="submit" variant="secondary" size="sm">{r.status === 'novy' ? 'Označiť ako vyriešené' : `Vyriešené ${dateTime(r.resolved_at)} · vrátiť späť`}</Button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
