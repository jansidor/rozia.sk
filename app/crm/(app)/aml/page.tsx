import type { Metadata } from 'next';
import Link from 'next/link';
import { requireStaff } from '@/lib/crm/session';
import { Empty, Flash, PageTitle } from '@/components/crm-ui';
import { AML_STATE_LABEL, amlState, sortAml, type AmlOverviewRow } from '@/lib/crm/aml';

export const metadata: Metadata = { title: 'AML / KYC' };
export const dynamic = 'force-dynamic';

const BADGE = {
  chyba: 'bg-warning-bg text-warning ring-warning/30',
  caka: 'bg-info-bg text-info ring-info/30',
  zamietnuty: 'bg-danger-bg text-danger ring-danger/30',
  ok: 'bg-green-50 text-success ring-success/30',
} as const;

export default async function AmlOverview({ searchParams }: { searchParams: Promise<{ chyba?: string; vsetky?: string }> }) {
  const sp = await searchParams;
  const { supa, me } = await requireStaff('broker', 'admin');
  const isAdmin = me.role === 'admin';
  const [{ data, error }, { data: staffData }] = await Promise.all([
    supa.rpc('aml_overview'),
    isAdmin ? supa.from('staff').select('id, full_name').limit(500) : Promise.resolve({ data: null }),
  ]);
  const names = new Map(((staffData ?? []) as { id: string; full_name: string }[]).map((s) => [s.id, s.full_name]));
  const all = sortAml((data ?? []) as AmlOverviewRow[]);
  const todo = all.filter((r) => amlState(r) !== 'ok');
  const showAll = sp.vsetky === '1';
  const rows = showAll ? all : todo;
  const pending = all.reduce((n, r) => n + r.pending, 0);
  const high = all.reduce((n, r) => n + r.high_risk, 0);

  return (
    <>
      <PageTitle lead="Evidencia AML dotazníka a overenia totožnosti pri aktívnych náboroch. CRM neukladá rodné čísla ani čísla dokladov.">AML / KYC</PageTitle>
      <Flash error={sp.chyba ?? (error ? 'Prehľad AML sa nepodarilo načítať.' : undefined)} />

      <dl className="tabular mb-6 grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-subtle bg-white p-4 shadow-card"><dt className="text-muted">Nábory na riešenie</dt><dd className="mt-1 text-2xl font-semibold">{todo.length}</dd></div>
        <div className="rounded-2xl border border-subtle bg-white p-4 shadow-card"><dt className="text-muted">{isAdmin ? 'Záznamy na kontrolu' : 'Záznamy čakajú na admina'}</dt><dd className="mt-1 text-2xl font-semibold">{pending}</dd></div>
        <div className="rounded-2xl border border-subtle bg-white p-4 shadow-card"><dt className="text-muted">Vysoké riziko</dt><dd className="mt-1 text-2xl font-semibold">{high}</dd></div>
      </dl>

      <p className="mb-3">
        {showAll
          ? <Link href="/crm/aml/" className="font-semibold text-green-700 underline-offset-4 hover:underline">Ukázať len nábory na riešenie</Link>
          : <Link href="/crm/aml/?vsetky=1" className="font-semibold text-green-700 underline-offset-4 hover:underline">Ukázať všetky nábory</Link>}
      </p>

      {rows.length === 0 ? (
        <Empty>{all.length === 0 ? 'Zatiaľ nemáte aktívny nábor.' : 'AML evidencia je pri všetkých náboroch v poriadku.'}</Empty>
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => {
            const st = amlState(r);
            return (
              <li key={r.mandate_id} className="rounded-2xl border border-subtle bg-white p-4 shadow-card">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Link href={`/crm/aml/${r.mandate_id}/`} className="text-lg font-semibold underline-offset-4 hover:underline">{r.title}</Link>
                    {isAdmin && <span className="block text-muted">{names.get(r.broker_id) ?? 'Maklér'}</span>}
                  </div>
                  <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 font-semibold ring-1 ring-inset ${BADGE[st]}`}>{AML_STATE_LABEL[st]}</span>
                </div>
                <p className="mt-2 text-muted">
                  Predávajúci {r.sellers}, kupujúci {r.buyers}, schválené {r.approved}{r.pending ? `, čaká ${r.pending}` : ''}{r.rejected ? `, zamietnuté ${r.rejected}` : ''}{r.high_risk ? `, vysoké riziko ${r.high_risk}` : ''}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
