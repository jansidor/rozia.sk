import { requireStaff } from '@/lib/crm/session';
import { toCsv } from '@/lib/crm/ledger';
import { branchAddress, filterBranches, parseBranchFilters, type BranchRow } from '@/lib/crm/branches';

export const dynamic = 'force-dynamic';

/** Pobočky ako CSV (Export v zozname). Len admin. */
export async function GET(request: Request): Promise<Response> {
  const { supa } = await requireStaff('admin');
  const f = parseBranchFilters(Object.fromEntries(new URL(request.url).searchParams));
  const { data, error } = await supa.from('branches').select('id, name, city, street, zip, phone, email, active').order('name').limit(500);
  if (error) return new Response('Pobočky sa nepodarilo načítať.', { status: 500, headers: { 'cache-control': 'no-store' } });
  const rows = filterBranches((data ?? []) as BranchRow[], f);
  const csv = toCsv(
    ['Názov', 'Adresa', 'Telefón', 'E-mail', 'Stav'],
    rows.map((b) => [b.name, branchAddress(b), b.phone ?? '', b.email ?? '', b.active ? 'Aktívna' : 'Neaktívna']),
  );
  return new Response(csv, {
    headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="pobocky.csv"', 'cache-control': 'no-store' },
  });
}
