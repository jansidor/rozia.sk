import type { Metadata } from 'next';
import Link from '@/components/crm-link';
import { requireStaff } from '@/lib/crm/session';
import { Empty, Flash, PageTitle, dateTime } from '@/components/crm-ui';
import { Button } from '@/components/ui/button';
import { resolveError, resolveIssue } from '@/app/crm/actions';

export const metadata: Metadata = { title: 'Hlásenia problémov' };
export const dynamic = 'force-dynamic';

interface Crash {
  id: string; kind: 'server' | 'prehliadac'; route: string; message: string; occurrences: number; first_seen: string; last_seen: string; status: 'novy' | 'vyriesene'; resolved_at: string | null;
}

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
  let cq = supa.from('error_logs').select('id, kind, route, message, occurrences, first_seen, last_seen, status, resolved_at').order('last_seen', { ascending: false }).limit(100);
  if (!all) cq = cq.eq('status', 'novy');
  const { data: crashData, error: crashError } = await cq;
  const crashes = (crashData ?? []) as unknown as Crash[];
  const name = (r: Report) => (Array.isArray(r.reporter) ? r.reporter[0] : r.reporter)?.full_name ?? 'Neznámy';

  return (
    <>
      <PageTitle lead="Hlásenia, ktoré makléri poslali tlačidlom „Nahlásiť problém“, a automaticky zachytené pády. Zobrazuje sa najnovších 100.">Hlásenia problémov</PageTitle>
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
      <h2 className="mb-1 mt-10 text-xl font-semibold">Automaticky zachytené pády</h2>
      <p className="mb-4 text-muted">Chyby, pri ktorých stránka alebo akcia zlyhala, aj keď ich maklér nenahlásil. Rovnaké chyby sú zlúčené (počet výskytov). Ukladá sa len cesta bez id a krátky text chyby, nič o klientoch ani z formulárov.</p>
      {crashError && <p role="alert" className="mb-3 rounded-xl border border-danger bg-danger-bg px-4 py-3 font-medium text-danger">Pády sa nepodarilo načítať.</p>}
      {crashes.length === 0 ? <Empty>{all ? 'Zatiaľ žiadne pády.' : 'Žiadne nevyriešené pády.'}</Empty> : (
        <ul className="space-y-3">
          {crashes.map((c) => (
            <li key={c.id} className={`rounded-2xl border bg-white p-4 shadow-card ${c.status === 'novy' ? 'border-danger' : 'border-subtle'}`}>
              <p className="font-semibold">{c.route} <span className="font-normal text-muted">· {c.kind === 'server' ? 'server' : 'prehliadač'} · {c.occurrences}× · naposledy {dateTime(c.last_seen)}</span></p>
              <p className="mt-2 break-words">{c.message}</p>
              <p className="mt-1 text-muted">Prvýkrát {dateTime(c.first_seen)}</p>
              <form action={resolveError} className="mt-3">
                <input type="hidden" name="id" value={c.id} />
                <input type="hidden" name="resolved" value={c.status === 'novy' ? '1' : '0'} />
                <Button type="submit" variant="secondary" size="sm">{c.status === 'novy' ? 'Označiť ako vyriešené' : `Vyriešené ${dateTime(c.resolved_at)} · vrátiť späť`}</Button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
