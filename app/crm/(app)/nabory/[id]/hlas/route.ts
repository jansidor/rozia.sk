import { requireStaff } from '@/lib/crm/session';
import { friendlyError } from '@/lib/crm/errors';
import { isWorksheetKind } from '@/lib/crm/worksheets';
import { extractFields, transcriptFromForm } from '@/lib/crm/voice-api';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/**
 * Hlasový záznam náboru → text → návrh hodnôt pracovného listu. Vstup: nahrávka (audio) a súhlas klienta, alebo vložený text prepisu.
 * Nahrávka sa neukladá, prepis sa nezapisuje do logov. Výsledok je len návrh pre formulár: maklér ho skontroluje a uloží sám.
 * Pred každým použitím sa zaráta denný limit (voice_quota, 0029), ktorý zároveň overí, že ide o nábor makléra.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const origin = request.headers.get('origin');
  if (!origin || new URL(origin).host !== new URL(request.url).host) return json({ error: 'Neplatná požiadavka.' }, 403);
  const { id } = await params;
  if (!UUID.test(id)) return json({ error: 'Nábor neexistuje.' }, 404);
  const { supa } = await requireStaff('broker', 'admin');

  const form = await request.formData().catch(() => null);
  if (!form) return json({ error: 'Požiadavku sa nepodarilo prečítať.' }, 400);
  const { data: mandate } = await supa.from('mandates').select('property_type').eq('id', id).maybeSingle();
  if (!mandate) return json({ error: 'Nábor neexistuje.' }, 404);
  const kind = mandate.property_type === 'chaty' ? 'domy' : mandate.property_type;
  if (!isWorksheetKind(kind)) return json({ error: 'Najprv nastavte typ nehnuteľnosti v detaile náboru.' }, 422);

  const res = await transcriptFromForm(form, async () => {
    const { error } = await supa.rpc('voice_quota', { p_mandate: id });
    return error ? friendlyError(error.message) : null;
  });
  if ('error' in res) return json({ error: res.error }, res.status);
  try {
    return json({ transcript: res.transcript, values: await extractFields(kind, res.transcript, process.env.ANTHROPIC_API_KEY ?? '') });
  } catch (e) {
    console.error('voice extract failed:', e instanceof Error ? e.message : 'unknown');
    return json({ error: 'Prepis sa nepodaril. Skúste to znova o chvíľu.' }, 502);
  }
}
