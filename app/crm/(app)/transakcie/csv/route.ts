import { requireStaff } from '@/lib/crm/session';
import { toCsv } from '@/lib/crm/ledger';
import { filterTransactions, loadTransactions, parseTransactionFilters } from '@/lib/crm/transactions';

export const dynamic = 'force-dynamic';

const day = (iso: string | null) => (iso ? new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeZone: 'Europe/Bratislava' }).format(new Date(iso)) : '');

/** Transakcie ako CSV (Export v zozname). Čítanie ide v mene prihláseného, funkcia list_transactions dá maklérovi len jeho obchody, manažérovi a adminovi všetky. */
export async function GET(request: Request): Promise<Response> {
  const { supa } = await requireStaff('broker', 'admin');
  const sp = Object.fromEntries(new URL(request.url).searchParams);
  const f = parseTransactionFilters(sp);
  const [{ rows: all, error }, { data: branchData }] = await Promise.all([
    loadTransactions(supa),
    supa.from('branches').select('id, name').limit(200),
  ]);
  const rows = filterTransactions(all, f);
  if (error) return new Response('Transakcie sa nepodarilo načítať.', { status: 500, headers: { 'cache-control': 'no-store' } });
  const branches = new Map(((branchData ?? []) as { id: string; name: string }[]).map((b) => [b.id, b.name]));
  const csv = toCsv(
    ['Typ transakcie', 'Nehnuteľnosť', 'Maklér', 'Pobočka', 'Brutto odmena', 'Koeficient %', 'Netto odmena', 'Predaj', 'Ukončenie predaja'],
    rows.map((r) => [
      r.typ, r.title, r.brokerName, r.branchId ? branches.get(r.branchId) ?? '' : '', r.gross, r.share == null ? null : Math.round(r.share * 100),
      r.net, r.salePrice, day(r.closedAt),
    ]),
  );
  return new Response(csv, {
    headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="transakcie.csv"', 'cache-control': 'no-store' },
  });
}
