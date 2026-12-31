import type { Metadata } from 'next';
import Link from '@/components/crm-link';
import { requireStaff } from '@/lib/crm/session';
import { Empty, Flash, PageTitle, eur } from '@/components/crm-ui';
import { setBrokerGoal } from '@/app/crm/actions';
import { progress, quarterOf, type GoalRow } from '@/lib/crm/goals';
import { inputStyles } from '@/components/ui/field';
import { Button } from '@/components/ui/button';
import { DEFAULT_PERIOD, PERIODS, computeKpi, delta, kpiByBroker, monthlyTrend, pct, resolveRange } from '@/lib/crm/kpi';
import { loadKpiData } from '@/lib/crm/kpi-load';
import { todayBratislava } from '@/lib/crm/tasks';

export const metadata: Metadata = { title: 'Výkon makléra' };
export const dynamic = 'force-dynamic';

function Delta({ d }: { d: ReturnType<typeof delta> }) {
  if (!d) return null;
  const cls = d.dir === 'up' ? 'text-success' : d.dir === 'down' ? 'text-danger' : 'text-muted';
  return <span className={`mt-1 block font-medium ${cls}`}>{d.dir === 'up' ? '▲ ' : d.dir === 'down' ? '▼ ' : ''}{d.text} oproti predošlému</span>;
}

function Stat({ label, value, hint, change }: { label: string; value: string; hint?: string; change?: ReturnType<typeof delta> }) {
  return (
    <div className="rounded-2xl border border-subtle bg-white p-4 shadow-card">
      <dt className="text-muted">{label}</dt>
      <dd className="tabular mt-1 text-2xl font-semibold">{value}</dd>
      {hint && <dd className="mt-1 text-muted">{hint}</dd>}
      {change && <dd><Delta d={change} /></dd>}
    </div>
  );
}

function GoalBar({ label, actual, target, pr, rest }: { label: string; actual: string; target: string; pr: ReturnType<typeof progress>; rest: string }) {
  const tone = pr.done ? 'text-success' : pr.onTrack === false ? 'text-danger' : 'text-muted';
  const note = pr.done ? 'Cieľ splnený.' : `Chýba ${rest}, zostáva ${pr.daysLeft} dní.${pr.onTrack === false ? ' Pri terajšom tempe cieľ nevyjde.' : pr.onTrack ? ' Tempo stačí.' : ''}`;
  return (
    <li>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-medium">{label}</span>
        <span className="tabular">{actual} z {target} ({pr.pct} %)</span>
      </div>
      <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, pr.pct)} className="mt-1 h-3 overflow-hidden rounded-full bg-surface ring-1 ring-subtle">
        <div className={'h-full ' + (pr.done ? 'bg-green-700' : 'bg-green-500')} style={{ width: `${Math.min(100, pr.pct)}%` }} />
      </div>
      <p className={'mt-1 ' + tone}>{note}</p>
    </li>
  );
}

export default async function Performance({ searchParams }: { searchParams: Promise<{ obdobie?: string; od?: string; do?: string; ok?: string; chyba?: string }> }) {
  const sp = await searchParams;
  const { supa, me } = await requireStaff('broker', 'admin');
  const isAdmin = me.role === 'admin';
  const now = new Date();
  const range = resolveRange(sp, now);
  const period = range.key;

  const quarter = quarterOf(now);
  const [data, { data: staffData }, { data: goalData }] = await Promise.all([
    loadKpiData(supa, me),
    isAdmin ? supa.from('staff').select('id, full_name, role').in('role', ['broker', 'admin']).limit(500) : Promise.resolve({ data: null }),
    supa.from('broker_goals').select('period_start, target_payout, target_deals').eq('broker_id', me.id).eq('period_start', quarter.key).maybeSingle(),
  ]);
  const goal = (goalData ?? null) as GoalRow | null;
  const qKpi = kpiByBroker([me.id], data, quarter.start, quarter.end)[0]!.kpi;
  const failed = data.failed;
  const kpi = computeKpi(data, range.from, range.to);
  const prev = computeKpi(data, range.prevFrom, range.prevTo);
  const trend = monthlyTrend(data, now);
  const staffRows = (staffData ?? []) as { id: string; full_name: string; role: string }[];
  const names = new Map(staffRows.map((s) => [s.id, s.full_name]));
  // Makléri vždy; admini (ktorí tiež robia obchody) len ak majú nábory, ocenenia alebo provízie.
  const active = new Set([...data.mandates.map((m) => m.broker_id), ...data.valuations.map((v) => v.assigned_to), ...data.commissions.map((c) => c.broker_id)]);
  const brokers = isAdmin
    ? kpiByBroker(staffRows.filter((s) => s.role === 'broker' || active.has(s.id)).map((s) => s.id), data, range.from, range.to)
    : [];
  const periodLabel = range.label;
  const csvHref = period === 'vlastne' ? `/crm/vykon/csv/?od=${sp.od}&do=${sp.do}` : `/crm/vykon/csv/?obdobie=${period}`;
  const today = todayBratislava(now);

  return (
    <>
      <PageTitle lead={isAdmin ? `Výkon maklérov za obdobie: ${periodLabel}.` : `Váš výkon za obdobie: ${periodLabel}.`}>
        Výkon makléra
      </PageTitle>
      {failed && <p role="alert" className="mb-4 rounded-xl border border-danger bg-danger-bg px-4 py-3 font-medium text-danger">Údaje sa nepodarilo načítať celé, čísla môžu byť neúplné.</p>}

      <Flash ok={sp.ok} error={sp.chyba} />
      <section aria-labelledby="ciel" className="mb-8 rounded-2xl border border-subtle bg-white p-4 shadow-card">
        <h2 id="ciel" className="mb-1 text-xl font-semibold">Váš cieľ: {quarter.label}</h2>
        <p className="mb-3 text-muted">Plnenie sa počíta zo zaúčtovaných provízií a uzavretých obchodov v tomto štvrťroku, bez ohľadu na zvolené obdobie nižšie.</p>
        {goal && (
          <ul className="mb-4 space-y-3">
            {goal.target_payout !== null && (() => {
              const t = Number(goal.target_payout); const pr = progress(t, qKpi.brokerAmount, quarter, now);
              return <GoalBar key="p" label="Výplata makléra" actual={eur(qKpi.brokerAmount)} target={eur(t)} pr={pr} rest={eur(pr.remaining)} />;
            })()}
            {goal.target_deals !== null && (() => {
              const pr = progress(goal.target_deals, qKpi.closedDeals, quarter, now);
              return <GoalBar key="d" label="Uzavreté obchody" actual={String(qKpi.closedDeals)} target={String(goal.target_deals)} pr={pr} rest={String(pr.remaining)} />;
            })()}
          </ul>
        )}
        <form action={setBrokerGoal} className="flex flex-wrap items-end gap-3">
          <label className="block"><span className="mb-1 block font-medium">Výplata (€)</span>
            <input name="payout" inputMode="decimal" defaultValue={goal?.target_payout ?? ''} className={inputStyles} /></label>
          <label className="block"><span className="mb-1 block font-medium">Obchody</span>
            <input name="deals" inputMode="numeric" defaultValue={goal?.target_deals ?? ''} className={inputStyles} /></label>
          <Button type="submit">{goal ? 'Zmeniť cieľ' : 'Nastaviť cieľ'}</Button>
        </form>
        <p className="mt-2 text-muted">Obe polia prázdne cieľ zrušia.</p>
      </section>

      <nav aria-label="Obdobie" className="mb-4 flex flex-wrap gap-2">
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
      <form method="get" action="/crm/vykon/" className="mb-6 flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="mb-1 block font-medium">Od</span>
          <input type="date" name="od" required max={today} defaultValue={period === 'vlastne' ? sp.od : ''} className={inputStyles} />
        </label>
        <label className="block">
          <span className="mb-1 block font-medium">Do</span>
          <input type="date" name="do" required max={today} defaultValue={period === 'vlastne' ? sp.do : ''} className={inputStyles} />
        </label>
        <Button type="submit" variant="secondary">Zobraziť obdobie</Button>
        <a href={csvHref} className="inline-flex min-h-11 items-center px-2 font-semibold text-green-700 underline-offset-4 hover:underline">Stiahnuť CSV</a>
      </form>

      <h2 className="mb-3 text-xl font-semibold">Nábory</h2>
      <dl className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Pridelené ocenenia" value={String(kpi.assignedValuations)} change={delta(kpi.assignedValuations, prev.assignedValuations)} />
        <Stat label="Nové nábory" value={String(kpi.newMandates)} hint={`z ocenenia: ${kpi.mandatesFromValuation}`} change={delta(kpi.newMandates, prev.newMandates)} />
        <Stat label="Z ocenenia na nábor" value={pct(kpi.valuationToMandate)} hint="nábory z ocenení / pridelené ocenenia" />
        <Stat label="Aktívne nábory teraz" value={String(kpi.activeMandates)} />
      </dl>

      <h2 className="mb-3 text-xl font-semibold">Obchody</h2>
      <dl className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Uzavreté obchody" value={String(kpi.closedDeals)} change={delta(kpi.closedDeals, prev.closedDeals)} />
        <Stat label="Nedohodnuté nábory" value={String(kpi.lostMandates)} />
        <Stat label="Úspešnosť" value={pct(kpi.closeRate)} hint="uzavreté / (uzavreté + nedohodnuté)" change={delta(kpi.closeRate, prev.closeRate, 'pct')} />
        <Stat label="Priemerne dní do uzavretia" value={kpi.avgDaysToClose == null ? '–' : String(kpi.avgDaysToClose)} />
      </dl>

      <h2 className="mb-3 text-xl font-semibold">Provízie</h2>
      <dl className="mb-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Hrubá provízia bez DPH" value={eur(kpi.gross)} hint={`zaúčtované obchody: ${kpi.commissionsBooked}`} change={delta(kpi.gross, prev.gross, 'eur')} />
        <Stat label="Výplata makléra" value={eur(kpi.brokerAmount)} change={delta(kpi.brokerAmount, prev.brokerAmount, 'eur')} />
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
