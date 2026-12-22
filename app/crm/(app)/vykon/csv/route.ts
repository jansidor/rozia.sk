import { requireStaff } from '@/lib/crm/session';
import { toCsv } from '@/lib/crm/ledger';
import { kpiByBroker, computeKpi, resolveRange } from '@/lib/crm/kpi';
import { loadKpiData } from '@/lib/crm/kpi-load';

export const dynamic = 'force-dynamic';

/** KPI výkonu za obdobie ako CSV: admin po maklérovi, maklér len svoje (jeden riadok). Čítanie ide v mene používateľa (RLS). */
export async function GET(request: Request): Promise<Response> {
  const { supa, me } = await requireStaff('broker', 'admin');
  const sp = new URL(request.url).searchParams;
  const range = resolveRange({ obdobie: sp.get('obdobie') ?? undefined, od: sp.get('od') ?? undefined, do: sp.get('do') ?? undefined }, new Date());
  const isAdmin = me.role === 'admin';
  const [data, { data: staffData }] = await Promise.all([
    loadKpiData(supa, me),
    isAdmin ? supa.from('staff').select('id, full_name, role').in('role', ['broker', 'admin']).limit(500) : Promise.resolve({ data: null }),
  ]);
  if (data.failed) return new Response('Údaje sa nepodarilo načítať.', { status: 500, headers: { 'cache-control': 'no-store' } });
  const staff = (staffData ?? []) as { id: string; full_name: string; role: string }[];
  const active = new Set([...data.mandates.map((m) => m.broker_id), ...data.valuations.map((v) => v.assigned_to), ...data.commissions.map((c) => c.broker_id)]);
  const entries = isAdmin
    ? kpiByBroker(staff.filter((s) => s.role === 'broker' || active.has(s.id)).map((s) => s.id), data, range.from, range.to)
        .map((e) => ({ name: staff.find((s) => s.id === e.id)?.full_name ?? 'Maklér', kpi: e.kpi }))
    : [{ name: me.fullName, kpi: computeKpi(data, range.from, range.to) }];
  const csv = toCsv(
    ['Maklér', 'Pridelené ocenenia', 'Nové nábory', 'Z ocenenia', 'Uzavreté obchody', 'Nedohodnuté', 'Úspešnosť %', 'Dní do uzavretia', 'Hrubá provízia', 'Výplata makléra', 'Podiel Rozie'],
    entries.map(({ name, kpi: k }) => [
      name, k.assignedValuations, k.newMandates, k.mandatesFromValuation, k.closedDeals, k.lostMandates,
      k.closeRate == null ? null : Math.round(k.closeRate * 100), k.avgDaysToClose, k.gross, k.brokerAmount, isAdmin ? k.companyAmount : null,
    ]),
  );
  return new Response(csv, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="vykon-${range.file}.csv"`,
      'cache-control': 'no-store',
    },
  });
}
