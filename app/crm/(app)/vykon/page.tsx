import type { Metadata } from 'next';
import Link from 'next/link';
import { requireStaff } from '@/lib/crm/session';
import { Empty, PageTitle, eur } from '@/components/crm-ui';
import {
  DEFAULT_PERIOD, PERIODS, computeKpi, kpiByBroker, monthlyTrend, parsePeriod, pct, periodStart,
  type KpiCommission, type KpiMandate, type KpiValuation,
} from '@/lib/crm/kpi';

export const metadata: Metadata = { title: 'Výkon makléra' };
export const dynamic = 'force-dynamic';

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-2xl border border-subtle bg-white p-4 shadow-card">
      <dt className="text-muted">{label}</dt>
      <dd className="tabular mt-1 text-2xl font-semibold">{value}</dd>
      {hint && <dd className="mt-1 text-muted">{hint}</dd>}
    </div>
  );
}

export default async function Performance({ searchParams }: { searchParams: Promise<{ obdobie?: string }> }) {
  const sp = await searchParams;
  const { supa, me } = await requireStaff('broker', 'admin');
  const isAdmin = me.role === 'admin';
  const period = parsePeriod(sp.obdobie);
  const now = new Date();
  const from = periodStart(period, now);

  // Brokerovi RLS vráti len jeho riadky, adminovi všetky; filter robíme aj tu, aby sa nikomu nezamiešali cudzie.
  const [{ data: mData, error: mErr }, { data: vData, error: vErr }, { data: cData, error: cErr }, { data: staffData }] = await Promise.all([
    supa.from('mandates').select('broker_id, status, created_at, closed_at, valuation_id').limit(5000),
    supa.from('valuations').select('assigned_to, status, assigned_at').not('assigned_to', 'is', null).limit(5000),
    supa.from('deal_commissions').select('broker_id, closed_at, gross, broker_amount, company_amount').limit(5000),
    isAdmin ? supa.from('staff').select('id, full_name, role').in('role', ['broker', 'admin']).limit(500) : Promise.resolve({ data: null }),
  ]);
  const mine = <T extends { broker_id?: string; assigned_to?: string | null }>(r: T) => isAdmin || (r.broker_id ?? r.assigned_to) === me.id;
  const data = {
    mandates: ((mData ?? []) as KpiMandate[]).filter(mine),
    valuations: ((vData ?? []) as KpiValuation[]).filter(mine),
    commissions: ((cData ?? []) as KpiCommission[]).filter(mine),
  };
  const failed = Boolean(mErr || vErr || cErr);
  const kpi = computeKpi(data, from, now);
  const trend = monthlyTrend(data, now);
  const staffRows = (staffData ?? []) as { id: string; full_name: string; role: string }[];
  const names = new Map(staffRows.map((s) => [s.id, s.full_name]));
  // Makléri vždy; admin (ktorí tiež robia obchody) len ak majú nábory, ocenenia alebo provízie.
  const active = new Set([...data.mandates.map((m) => m.broker_id), ...data.valuations.map((v) => v.assigned_to), ...data.commissions.map((c) => c.broker_id)]);
  const brokers = isAdmin
    ? kpiByBroker(staffRows.filter((s) => s.role === 'broker' || active.has(s.id)).map((s) => s.id), data, from, now)
    : [];
  const periodLabel = period === 'rok' ? `od 1. januára ${now.getUTCFullYear()}` : `posledných ${PERIODS.find((p) => p.key === period)!.label}`;

  return (
    <>
      <PageTitle lead={isAdmin ? `Výkon maklérov za obdobie: ${periodLabel}.` : `Váš výkon za obdobie: ${periodLabel}.`}>
        Výkon makléra
      </PageTitle>
      {failed && <p role="alert" className="mb-4 rounded-xl border border-danger bg-danger-bg px-4 py-3 font-medium text-danger">Údaje sa nepodarilo načítať celé, čísla môžu byť neúplné.</p>}

      <nav aria-label="Obdobie" className="mb-6 flex flex-wrap gap-2">
        {[...PERIODS.map((p) => ({ key: p.key as string, label: p.label })), { key: 'rok', label: 'Od začiatku roka' }].map((p) => {
          const on = p.key === period;
          return (
            <Link
              key={p.key}
              href={p.key === DEFAULT_PERIOD ? '/crm/vykon/' : `/crm/vykon/?obdobie=${p.key}`}
              aria-current={on ? 'page' : undefined}
              className={`inline-flex min-h-11 items-center rounded-full px-4 font-semibold ring-1 ring-inset ${on ? 'bg-green-700 text-white ring-green-700' : 'bg-white text-ink ring-control hover:bg-green-50'}`}
            >
              {p.label}
            </Link>
          );
        })}
      </nav>

      <h2 className="mb-3 text-xl font-semibold">Nábory</h2>
      <dl className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Pridelené ocenenia" value={String(kpi.assignedValuations)} />
        <Stat label="Nové nábory" value={String(kpi.newMandates)} hint={`z ocenenia: ${kpi.mandatesFromValuation}`} />
        <Stat label="Z ocenenia na nábor" value={pct(kpi.valuationToMandate)} hint="nábory z ocenení / pridelené ocenenia" />
        <Stat label="Aktívne nábory teraz" value={String(kpi.activeMandates)} />
      </dl>

      <h2 className="mb-3 text-xl font-semibold">Obchody</h2>
      <dl className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Uzavreté obchody" value={String(kpi.closedDeals)} />
        <Stat label="Nedohodnuté nábory" value={String(kpi.lostMandates)} />
        <Stat label="Úspešnosť" value={pct(kpi.closeRate)} hint="uzavreté / (uzavreté + nedohodnuté)" />
        <Stat label="Priemerne dní do uzavretia" value={kpi.avgDaysToClose == null ? '–' : String(kpi.avgDaysToClose)} />
      </dl>

      <h2 className="mb-3 text-xl font-semibold">Provízie</h2>
      <dl className="mb-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Hrubá provízia bez DPH" value={eur(kpi.gross)} hint={`zaúčtované obchody: ${kpi.commissionsBooked}`} />
        <Stat label="Výplata makléra" value={eur(kpi.brokerAmount)} />
        {isAdmin && <Stat label="Podiel Rozie" value={eur(kpi.companyAmount)} />}
        <Stat label="Priemerná provízia na obchod" value={eur(kpi.avgGross)} />
      </dl>

      {isAdmin && (
        <section aria-labelledby="podla-maklerov" className="mb-8">
          <h2 id="podla-maklerov" className="mb-3 text-xl font-semibold">Podľa maklérov</h2>
          {brokers.length === 0 ? <Empty>Zatiaľ žiadni makléri.</Empty> : (
            <div className="overflow-x-auto rounded-2xl border border-subtle bg-white shadow-card">
              <table className="tabular w-full min-w-[48rem] text-left">
                <thead className="text-muted">
                  <tr>
                    {['Maklér', 'Ocenenia', 'Nové nábory', 'Obchody', 'Úspešnosť', 'Hrubá provízia', 'Výplata makléra'].map((h) => (
                      <th key={h} scope="col" className="px-4 py-2 font-medium">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {brokers.map(({ id, kpi: k }) => (
                    <tr key={id} className="border-t border-subtle">
                      <th scope="row" className="px-4 py-2 font-semibold">{names.get(id) ?? 'Maklér'}</th>
                      <td className="px-4 py-2">{k.assignedValuations}</td>
                      <td className="px-4 py-2">{k.newMandates}</td>
                      <td className="px-4 py-2">{k.closedDeals}</td>
                      <td className="px-4 py-2">{pct(k.closeRate)}</td>
                      <td className="px-4 py-2">{eur(k.gross)}</td>
                      <td className="px-4 py-2">{eur(k.brokerAmount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <section aria-labelledby="trend" className="mb-8">
        <h2 id="trend" className="mb-3 text-xl font-semibold">Posledných 6 mesiacov</h2>
        <div className="overflow-x-auto rounded-2xl border border-subtle bg-white shadow-card">
          <table className="tabular w-full min-w-[32rem] text-left">
            <thead className="text-muted">
              <tr>
                <th scope="col" className="px-4 py-2 font-medium">Mesiac</th>
                <th scope="col" className="px-4 py-2 font-medium">Nové nábory</th>
                <th scope="col" className="px-4 py-2 font-medium">Uzavreté obchody</th>
                <th scope="col" className="px-4 py-2 font-medium">Hrubá provízia</th>
              </tr>
            </thead>
            <tbody>
              {trend.map((t) => (
                <tr key={t.key} className="border-t border-subtle">
                  <th scope="row" className="px-4 py-2 font-semibold capitalize">{t.label}</th>
                  <td className="px-4 py-2">{t.mandates}</td>
                  <td className="px-4 py-2">{t.deals}</td>
                  <td className="px-4 py-2">{eur(t.gross)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <p className="text-muted">
        Čísla sú z údajov v Rozii: nábory podľa dátumu založenia, obchody a provízie podľa dátumu uzavretia. Provízie sú len tie, ktoré admin zaúčtoval v časti{' '}
        <Link href="/crm/provizie/" className="font-semibold underline underline-offset-4">Provízie</Link>.
        {!isAdmin && ' Vidíte len svoje čísla.'}
      </p>
    </>
  );
}
