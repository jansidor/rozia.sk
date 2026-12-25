import { requireStaff } from '@/lib/crm/session';
import { isSameOrigin } from '@/lib/crm/same-origin';
import { friendlyError } from '@/lib/crm/errors';
import { fieldsFor, isDocKey, sanitizeVoiceFields } from '@/lib/crm/doc-fields';
import { propertyKind } from '@/lib/crm/reservation';
import { extractContractValues, transcriptFromForm } from '@/lib/crm/voice-api';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const todayIso = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Bratislava' }).format(new Date());

/**
 * Diktát údajov do zmluvy: nahrávka (so súhlasom) alebo vložený text → prepis → návrh hodnôt polí zvoleného dokumentu.
 * Rovnaké služby a limit ako hlasový záznam náboru (OpenAI prepis, Claude extrakcia, voice_quota). Nahrávka ani prepis sa neukladajú
 * a prepis sa späť neposiela. Rodné čísla, doklady a IBAN sa z výsledku vždy vyhodia. Výsledok je len návrh, ktorý maklér skontroluje vo formulári.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  if (!isSameOrigin(request)) return json({ error: 'Neplatná požiadavka.' }, 403);
  const { id } = await params;
  if (!UUID.test(id)) return json({ error: 'Nábor neexistuje.' }, 404);
  const { supa } = await requireStaff('broker', 'admin');
  const form = await request.formData().catch(() => null);
  if (!form) return json({ error: 'Požiadavku sa nepodarilo prečítať.' }, 400);
  const doc = String(form.get('doc') ?? '');
  if (!isDocKey(doc)) return json({ error: 'Neznámy dokument.' }, 400);
  const sellerCount = Math.min(6, Math.max(1, Number(form.get('sellers')) || 1));
  const { data: mandate } = await supa.from('mandates').select('id, property_type').eq('id', id).maybeSingle();
  if (!mandate) return json({ error: 'Nábor neexistuje.' }, 404);

  const res = await transcriptFromForm(form, async () => {
    const { error } = await supa.rpc('voice_quota', { p_mandate: id });
    return error ? friendlyError(error.message) : null;
  });
  if ('error' in res) return json({ error: res.error }, res.status);
  const opts = { sellerCount, kind: propertyKind((mandate as { property_type: string | null }).property_type) };
  const voiceFields = fieldsFor(doc, opts).filter((f) => f.voice && !f.sensitive);
  try {
    const raw = await extractContractValues(voiceFields, res.transcript, todayIso(), process.env.ANTHROPIC_API_KEY ?? '');
    return json({ values: sanitizeVoiceFields(doc, raw, opts) });
  } catch (e) {
    console.error('voice contract extract failed:', e instanceof Error ? e.message : 'unknown');
    return json({ error: 'Prepis sa nepodaril. Skúste to znova o chvíľu.' }, 502);
  }
}
