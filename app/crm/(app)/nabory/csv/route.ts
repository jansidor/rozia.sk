import { requireStaff } from '@/lib/crm/session';
import { toCsv } from '@/lib/crm/ledger';
import { parseFilters } from '@/lib/crm/listing';
import { loadMandateList } from '@/lib/crm/mandate-list';
import { caseLabel } from '@/lib/crm/case';
import { propertyTypeLabel, transactionLabel } from '@/lib/crm/mandate';
import { STATUS_SK } from '@/components/crm-ui';

export const dynamic = 'force-dynamic';

const stamp = (iso: string) => new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Bratislava' }).format(new Date(iso));

/** Nehnuteľnosti ako CSV (Export v zozname), s tými istými filtrami. Čítanie ide v mene prihláseného (RLS). */
export async function GET(request: Request): Promise<Response> {
  const { supa, me } = await requireStaff('broker', 'admin');
  const f = parseFilters(Object.fromEntries(new URL(request.url).searchParams));
  const [{ rows, error }, { data: staffData }, { data: branchData }] = await Promise.all([
    loadMandateList(supa, f, me.id, { all: true, photos: false }),
    supa.from('staff').select('id, full_name').limit(500),
    supa.from('branches').select('id, name').limit(200),
  ]);
  if (error) return new Response('Nehnuteľnosti sa nepodarilo načítať.', { status: 500, headers: { 'cache-control': 'no-store' } });
  const staff = new Map(((staffData ?? []) as { id: string; full_name: string }[]).map((s) => [s.id, s.full_name]));
  const branches = new Map(((branchData ?? []) as { id: string; name: string }[]).map((b) => [b.id, b.name]));
  const csv = toCsv(
    ['ID', 'Názov', 'Typ', 'Transakcia', 'Cena', 'Stav', 'Lokalita', 'Maklér', 'Pobočka', 'Brutto odmena', 'Vytvorené', 'Aktualizované'],
    rows.map((r) => [
      caseLabel(r.caseNo), r.title, propertyTypeLabel(r.propertyType), transactionLabel(r.transaction), r.askingPrice, STATUS_SK[r.status] ?? r.status,
      r.address, staff.get(r.brokerId) ?? '', r.branchId ? branches.get(r.branchId) ?? '' : '', r.gross, stamp(r.createdAt), stamp(r.updatedAt),
    ]),
  );
  return new Response(csv, {
    headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="nehnutelnosti.csv"', 'cache-control': 'no-store' },
  });
}
