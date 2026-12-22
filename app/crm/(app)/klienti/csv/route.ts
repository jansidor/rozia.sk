import { requireStaff } from '@/lib/crm/session';
import { toCsv } from '@/lib/crm/ledger';
import { clientSource, loadClients, parseClientFilters } from '@/lib/crm/clients';

export const dynamic = 'force-dynamic';

/** Klienti ako CSV (Export v zozname). Čítanie ide v mene prihláseného, takže maklér dostane len svojich (RLS). */
export async function GET(request: Request): Promise<Response> {
  const { supa, me } = await requireStaff('broker', 'admin');
  const isAdmin = me.role === 'admin';
  const f = parseClientFilters(Object.fromEntries(new URL(request.url).searchParams), isAdmin);
  const [{ rows, error }, { data: staffData }] = await Promise.all([
    loadClients(supa, f, me.id),
    isAdmin ? supa.from('staff').select('id, full_name').limit(500) : Promise.resolve({ data: null }),
  ]);
  if (error) return new Response('Klientov sa nepodarilo načítať.', { status: 500, headers: { 'cache-control': 'no-store' } });
  const names = new Map(((staffData ?? []) as { id: string; full_name: string }[]).map((s) => [s.id, s.full_name]));
  const csv = toCsv(
    ['Meno', 'Firma', 'Telefón', 'E-mail', 'Maklér', 'Nábory', 'Zdroj'],
    rows.map((c) => [c.full_name, c.company_name ?? '', c.phone, c.email, isAdmin ? (c.owner_id ? names.get(c.owner_id) ?? '' : 'Nepridelený') : me.fullName, c.mandates?.[0]?.count ?? 0, clientSource(c.source)]),
  );
  return new Response(csv, {
    headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="klienti.csv"', 'cache-control': 'no-store' },
  });
}
