import { requireStaff } from '@/lib/crm/session';
import { toCsv } from '@/lib/crm/ledger';
import { loadTransactions, parseTransactionFilters } from '@/lib/crm/transactions';

export const dynamic = 'force-dynamic';

const day = (iso: string | null) => (iso ? new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeZone: 'Europe/Bratislava' }).format(new Date(iso)) : '');

/** Transakcie ako CSV (Export v zozname). Čítanie ide v mene prihláseného, takže maklér dostane len svoje (RLS). */
export async function GET(request: Request): Promise<Response> {
  const { supa } = await requireStaff('broker', 'admin');
  const sp = Object.fromEntries(new URL(request.url).searchParams);
  const f = parseTransactionFilters(sp);
  const [{ rows, error }, { data: staffData }, { data: branchData }] = await Promise.all([
    loadTransactions(supa, f),
    supa.from('staff').select('id, full_name').limit(500),
    supa.from('branches').select('id, name').limit(200),
  ]);
  if (error) return new Response('Transakcie sa nepodarilo načítať.', { status: 500, headers: { 'cache-control': 'no-store' } });
  const staff = new Map(((staffData ?? []) as { id: string; full_name: string }[]).map((s) => [s.id, s.full_name]));
  const branches = new Map(((branchData ?? []) as { id: string; name: string }[]).map((b) => [b.id, b.name]));
  const csv = toCsv(
    ['Typ transakcie', 'Nehnuteľnosť', 'Maklér', 'Pobočka', 'Brutto odmena', 'Koeficient %', 'Netto odmena', 'Predaj', 'Ukončenie predaja'],
    rows.map((r) => [
      r.typ, r.title, staff.get(r.brokerId) ?? '', r.branchId ? branches.get(r.branchId) ?? '' : '', r.gross, r.share == null ? null : Math.round(r.share * 100),
      r.net, r.salePrice, day(r.closedAt),
    ]),
  );
  return new Response(csv, {
    headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="transakcie.csv"', 'cache-control': 'no-store' },
  });
}
