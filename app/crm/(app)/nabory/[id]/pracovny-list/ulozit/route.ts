import { requireStaff } from '@/lib/crm/session';
import { friendlyError } from '@/lib/crm/errors';
import { isWorksheetKind, parseWorksheet } from '@/lib/crm/worksheets';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GENERIC = 'Uloženie sa nepodarilo. Skúste to znova.';

const see = (path: string, params: Record<string, string>) =>
  new Response(null, { status: 303, headers: { location: `${path}?${new URLSearchParams(params).toString()}`, 'cache-control': 'no-store' } });

/**
 * Uloženie pracovného listu bežným POST-om formulára (nie server action). Server action má v adrese identifikátor viazaný na nasadenie:
 * keď sa počas vypĺňania nasadí nová verzia, uloženie zlyhalo ticho alebo chybovou stránkou („Failed to find Server Action“).
 * Táto adresa je stabilná, takže uloženie prežije aj nové nasadenie. Chyby sa vždy vrátia ako hlásenie nad listom.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  const page = `/crm/nabory/${id}/pracovny-list/`;
  if (!UUID.test(id)) return see('/crm/nabory/', { chyba: GENERIC });
  const origin = request.headers.get('origin');
  if (!origin || new URL(origin).host !== new URL(request.url).host) return see(page, { chyba: GENERIC });

  const data = await request.formData().catch(() => null);
  if (!data) return see(page, { chyba: 'Formulár sa nepodarilo prečítať. Neuložené, skúste znova.' });
  const kind = String(data.get('kind') ?? '');
  if (!isWorksheetKind(kind)) return see(page, { chyba: GENERIC });
  const parsed = parseWorksheet(kind, (k) => data.getAll(k).map((v) => String(v)));
  if ('error' in parsed) return see(page, { chyba: `${parsed.error}. Neuložené – opravte a uložte znova.` });

  const { supa } = await requireStaff('broker', 'admin');
  const { error } = await supa.rpc('save_worksheet', { p_mandate: id, p_kind: kind, p_data: parsed.data });
  if (error) return see(page, { chyba: friendlyError(error.message) });
  if (String(data.get('po') ?? '') === 'detail') return see(`/crm/nabory/${id}/`, { ok: 'Pracovný list je uložený.' });
  return see(page, { ok: 'Uložené.' });
}
