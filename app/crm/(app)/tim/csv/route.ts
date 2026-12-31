import { requireStaff } from '@/lib/crm/session';
import { fetchAll } from '@/lib/crm/fetch-all';
import { toCsv } from '@/lib/crm/ledger';
import type { CareerStatus } from '@/lib/crm/career';
import { buildUserRows, filterUsers, parseUserFilters, USER_STATUS_LABEL, type ProfileRaw, type StaffRaw } from '@/lib/crm/users';

export const dynamic = 'force-dynamic';

/** Používatelia ako CSV (Export v zozname). Len admin: obsahuje firmu a kontakt. */
export async function GET(request: Request): Promise<Response> {
  const { supa } = await requireStaff('admin');
  const f = parseUserFilters(Object.fromEntries(new URL(request.url).searchParams));
  const yearAgo = new Date(Date.now() - 365 * 86_400_000).toISOString();
  const [{ data: staff, error }, { data: profileRows }, { data: branchRows }, { data: gciRows }] = await Promise.all([
    supa.from('staff').select('id, full_name, email, role, branch_id, availability, away_until, active, created_at').order('full_name').limit(1000),
    supa.from('staff_profiles').select('staff_id, phone, billing_name, photo_path, position, supervisor_id, commission_pct, is_manager'),
    supa.from('branches').select('id, name').limit(200),
    fetchAll(() => supa.from('deal_commissions').select('broker_id, gross').gte('closed_at', yearAgo).order('mandate_id')),
  ]);
  if (error) return new Response('Používateľov sa nepodarilo načítať.', { status: 500, headers: { 'cache-control': 'no-store' } });
  const gci = new Map<string, number>();
  for (const r of (gciRows ?? []) as { broker_id: string; gross: number }[]) gci.set(r.broker_id, (gci.get(r.broker_id) ?? 0) + Number(r.gross));
  const branches = new Map(((branchRows ?? []) as { id: string; name: string }[]).map((b) => [b.id, b.name]));
  const careers = new Map(await Promise.all(((staff ?? []) as StaffRaw[]).filter((x) => x.role === 'broker' || x.role === 'admin').map(async (x) =>
    [x.id, (((await supa.rpc('career_status', { p_staff: x.id })).data ?? [])[0] as CareerStatus | undefined) ?? null] as const)));
  const rows = filterUsers(buildUserRows((staff ?? []) as StaffRaw[], (profileRows ?? []) as ProfileRaw[], gci, careers), f);
  const csv = toCsv(
    ['ID', 'Meno', 'Názov firmy / SZČO', 'Pobočka', 'Pozícia', 'Rola', 'Percento %', 'E-mail', 'Telefón', 'Stav'],
    rows.map((r) => [r.code, r.name, r.company ?? '', r.branchId ? branches.get(r.branchId) ?? '' : '', r.position, r.roleLabel, r.level?.pct ?? null, r.email, r.phone ?? '', USER_STATUS_LABEL[r.status]]),
  );
  return new Response(csv, {
    headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="pouzivatelia.csv"', 'cache-control': 'no-store' },
  });
}
