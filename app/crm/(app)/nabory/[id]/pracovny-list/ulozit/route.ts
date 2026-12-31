import { requireStaff } from '@/lib/crm/session';
import { isSameOrigin } from '@/lib/crm/same-origin';
import { friendlyError } from '@/lib/crm/errors';
import { isWorksheetKind, parseWorksheet, type WorksheetData } from '@/lib/crm/worksheets';
import { mergeRecord } from '@/lib/crm/edit-merge';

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
  if (!isSameOrigin(request)) return see(page, { chyba: GENERIC });

  const data = await request.formData().catch(() => null);
  if (!data) return see(page, { chyba: 'Formulár sa nepodarilo prečítať. Neuložené, skúste znova.' });
  const kind = String(data.get('kind') ?? '');
  if (!isWorksheetKind(kind)) return see(page, { chyba: GENERIC });
  const parsed = parseWorksheet(kind, (k) => data.getAll(k).map((v) => String(v)));
  if ('error' in parsed) return see(page, { chyba: `${parsed.error}. Neuložené – opravte a uložte znova.` });

  const { supa } = await requireStaff('broker', 'admin');
  let toSave = parsed.data;
  // Úprava z dvoch okien naraz: polia, ktoré maklér nezmenil, sa vezmú z aktuálneho listu, aby sa zmena z druhého okna ticho nestratila.
  const origRaw = data.get('orig');
  if (typeof origRaw === 'string') {
    let orig: WorksheetData | null = null;
    try { const j = JSON.parse(origRaw) as unknown; if (j && typeof j === 'object' && !Array.isArray(j)) orig = j as WorksheetData; } catch { orig = null; }
    if (orig) {
      const { data: curRow } = await supa.from('mandate_worksheets').select('data').eq('mandate_id', id).eq('kind', kind).maybeSingle();
      const current = ((curRow as { data?: WorksheetData } | null)?.data ?? {}) as WorksheetData;
      const merged = mergeRecord(orig, current, parsed.data);
      if (merged.conflicts.length > 0) return see(page, { chyba: `Pracovný list medzitým zmenil niekto iný (${merged.conflicts.length} ${merged.conflicts.length === 1 ? 'pole' : 'polí'}). Neuložené, načítajte list znova, skontrolujte a uložte.` });
      toSave = merged.values;
    }
  }
  const { error } = await supa.rpc('save_worksheet', { p_mandate: id, p_kind: kind, p_data: toSave });
  if (error) return see(page, { chyba: friendlyError(error.message) });
  if (String(data.get('po') ?? '') === 'detail') return see(`/crm/nabory/${id}/`, { ok: 'Pracovný list je uložený.' });
  return see(page, { ok: 'Uložené.' });
}
