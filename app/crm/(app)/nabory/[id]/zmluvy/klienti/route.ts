import { requireStaff } from '@/lib/crm/session';
import { isSameOrigin } from '@/lib/crm/same-origin';
import { cleanSearch } from '@/lib/crm/listing';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/**
 * Hľadanie klienta, ktorého údaje sa vložia do zmluvy (kupujúci, nájomca, záujemca). Číta sa v mene používateľa (RLS: maklér len svojich
 * klientov, admin všetkých), najviac 8 výsledkov, bez zástupných a anonymizovaných klientov. Nič sa neukladá ani nezapisuje.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  if (!isSameOrigin(request)) return json({ error: 'Neplatná požiadavka.' }, 403);
  const { id } = await params;
  if (!UUID.test(id)) return json({ error: 'Nábor neexistuje.' }, 404);
  const { supa } = await requireStaff('broker', 'admin');
  const q = cleanSearch(new URL(request.url).searchParams.get('q') ?? '');
  if (q.length < 2) return json({ clients: [] });
  const like = `%${q}%`;
  const { data, error } = await supa
    .from('clients')
    .select('id, full_name, phone, email, address, birth_date, is_company, company_name, ico')
    .is('anonymized_at', null)
    .eq('is_placeholder', false)
    .or(`full_name.ilike.${like},phone.ilike.${like},email.ilike.${like},company_name.ilike.${like}`)
    .order('full_name', { ascending: true })
    .limit(8);
  if (error) return json({ error: 'Klientov sa nepodarilo načítať.' }, 502);
  const iso = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '');
  const clients = ((data ?? []) as { id: string; full_name: string; phone: string | null; email: string | null; address: string | null; birth_date: string | null; is_company: boolean | null; ico?: string | null; company_name: string | null }[])
    .map((c) => ({
      id: c.id, name: c.is_company && c.company_name ? c.company_name : c.full_name, phone: c.phone ?? '', email: c.email ?? '', address: c.address ?? '', birth: c.is_company ? '' : iso(c.birth_date),
      company: !!c.is_company, ico: c.is_company ? (c.ico ?? '') : '',
    }));
  return json({ clients });
}
