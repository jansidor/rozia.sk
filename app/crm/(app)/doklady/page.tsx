import type { Metadata } from 'next';
import Link from 'next/link';
import { requireStaff } from '@/lib/crm/session';
import { Empty, Flash, PageTitle } from '@/components/crm-ui';
import { docLabel, sortOverview, type OverviewRow } from '@/lib/crm/documents';

export const metadata: Metadata = { title: 'Kontrola dokladov' };
export const dynamic = 'force-dynamic';

export default async function DocumentsOverview({ searchParams }: { searchParams: Promise<{ chyba?: string; vsetky?: string }> }) {
  const sp = await searchParams;
  const { supa, me } = await requireStaff('broker', 'admin');
  const isAdmin = me.role === 'admin';
  const [{ data, error }, { data: staffData }] = await Promise.all([
    supa.rpc('documents_overview'),
    isAdmin ? supa.from('staff').select('id, full_name').limit(500) : Promise.resolve({ data: null }),
  ]);
  const names = new Map(((staffData ?? []) as { id: string; full_name: string }[]).map((s) => [s.id, s.full_name]));
  const all = sortOverview((data ?? []) as OverviewRow[]);
  const incomplete = all.filter((r) => r.done < r.required);
  const showAll = sp.vsetky === '1';
  const rows = showAll ? all : incomplete;
  const toCheck = isAdmin ? all.filter((r) => r.done > r.checked && r.done >= r.required && r.required > 0).length : 0;

  return (
    <>
      <PageTitle lead={isAdmin ? 'Aktívne nábory a povinné doklady, ktoré ešte chýbajú. Admin doklady po prijatí skontroluje.' : 'Vaše aktívne nábory a povinné doklady, ktoré ešte chýbajú.'}>
        Kontrola dokladov
      </PageTitle>
      <Flash error={sp.chyba ?? (error ? 'Prehľad dokladov sa nepodarilo načítať.' : undefined)} />

      <dl className="tabular mb-6 grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-subtle bg-white p-4 shadow-card"><dt className="text-muted">Aktívne nábory</dt><dd className="mt-1 text-2xl font-semibold">{all.length}</dd></div>
        <div className="rounded-2xl border border-subtle bg-white p-4 shadow-card"><dt className="text-muted">Chýbajú povinné doklady</dt><dd className="mt-1 text-2xl font-semibold">{incomplete.length}</dd></div>
        {isAdmin && <div className="rounded-2xl border border-subtle bg-white p-4 shadow-card"><dt className="text-muted">Čaká na kontrolu</dt><dd className="mt-1 text-2xl font-semibold">{toCheck}</dd></div>}
      </dl>

      <p className="mb-3">
        {showAll
          ? <Link href="/crm/doklady/" className="font-semibold text-green-700 underline-offset-4 hover:underline">Ukázať len nábory s chýbajúcimi dokladmi</Link>
          : <Link href="/crm/doklady/?vsetky=1" className="font-semibold text-green-700 underline-offset-4 hover:underline">Ukázať všetky nábory</Link>}
      </p>

      {rows.length === 0 ? (
        <Empty>{all.length === 0 ? 'Zatiaľ nemáte aktívny nábor.' : 'Všetky povinné doklady sú prijaté.'}</Empty>
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.mandate_id} className="rounded-2xl border border-subtle bg-white p-4 shadow-card">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <Link href={`/crm/doklady/${r.mandate_id}/`} className="text-lg font-semibold underline-offset-4 hover:underline">{r.title}</Link>
                  {isAdmin && <span className="block text-muted">{names.get(r.broker_id) ?? 'Maklér'}</span>}
                </div>
                <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 font-semibold ring-1 ring-inset ${r.done >= r.required ? 'bg-green-50 text-success ring-success/30' : 'bg-warning-bg text-warning ring-warning/30'}`}>
                  {r.done} z {r.required} povinných
                </span>
              </div>
              {r.missing.length > 0 && (
                <p className="mt-2 text-muted">Chýba: {r.missing.map((c) => docLabel(c)).join(', ')}</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
