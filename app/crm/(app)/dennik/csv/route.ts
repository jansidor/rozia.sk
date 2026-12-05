import { requireStaff } from '@/lib/crm/session';
import { LEDGER_KIND_LABEL, toCsv } from '@/lib/crm/ledger';
import { loadLedger } from '@/lib/crm/ledger-load';
import { parsePeriod, periodKey } from '@/lib/crm/statement';
import { one } from '@/components/crm-ui';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const stamp = (iso: string) =>
  new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Bratislava' }).format(new Date(iso));

/** Denník pohybov ako CSV pre účtovníctvo (len admin). Čítanie ide v mene admina (RLS). */
export async function GET(request: Request): Promise<Response> {
  const { supa } = await requireStaff('admin');
  const sp = new URL(request.url).searchParams;
  const period = parsePeriod(sp.get('obdobie') ?? undefined);
  const makler = sp.get('makler');
  const brokerId = makler && UUID.test(makler) ? makler : null;
  const [{ rows, error }, { data: staffData }] = await Promise.all([
    loadLedger(supa, period, brokerId),
    supa.from('staff').select('id, full_name').limit(500),
  ]);
  if (error) return new Response('Denník sa nepodarilo načítať.', { status: 500, headers: { 'cache-control': 'no-store' } });
  const names = new Map(((staffData ?? []) as { id: string; full_name: string }[]).map((s) => [s.id, s.full_name]));
  const csv = toCsv(
    ['Dátum', 'Pohyb', 'Nehnuteľnosť', 'ID náboru', 'Maklér', 'Hrubá provízia', 'Nárok makléra', 'Vyplatené', 'Podiel Rozie', 'Podiel %', 'Zapísal', 'Poznámka'],
    rows.map((r) => [
      stamp(r.at), LEDGER_KIND_LABEL[r.kind], one(r.mandate)?.title ?? '', r.mandate_id, names.get(r.broker_id) ?? '',
      Number(r.gross), Number(r.broker), Number(r.payout), Number(r.company), r.share == null ? null : Math.round(Number(r.share) * 100),
      r.actor ? names.get(r.actor) ?? '' : 'systém', r.note,
    ]),
  );
  return new Response(csv, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="dennik-pohybov-${periodKey(period)}.csv"`,
      'cache-control': 'no-store',
    },
  });
}
