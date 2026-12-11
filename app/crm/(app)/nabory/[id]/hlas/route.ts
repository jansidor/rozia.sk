import { requireStaff } from '@/lib/crm/session';
import { friendlyError } from '@/lib/crm/errors';
import { isWorksheetKind } from '@/lib/crm/worksheets';
import { MAX_AUDIO_BYTES, MAX_TRANSCRIPT_CHARS, detectAudio, redactPersonalNumbers } from '@/lib/crm/voice';
import { extractFields, transcribe, voiceConfigured } from '@/lib/crm/voice-api';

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
  const audio = form.get('audio');
  const pasted = String(form.get('transcript') ?? '').trim();
  const hasAudio = audio instanceof File && audio.size > 0;
  if (!hasAudio && !pasted) return json({ error: 'Nahrajte záznam alebo vložte text.' }, 400);
  if (hasAudio && form.get('consent') !== '1') return json({ error: 'Potvrďte, že klient so záznamom súhlasil.' }, 400);
  if (hasAudio && audio.size > MAX_AUDIO_BYTES) return json({ error: 'Záznam je väčší ako 4 MB (približne 15 minút). Nahrajte kratší.' }, 413);
  if (pasted.length > MAX_TRANSCRIPT_CHARS) return json({ error: 'Text je príliš dlhý.' }, 413);

  const { data: mandate } = await supa.from('mandates').select('property_type').eq('id', id).maybeSingle();
  if (!mandate) return json({ error: 'Nábor neexistuje.' }, 404);
  const kind = mandate.property_type === 'chaty' ? 'domy' : mandate.property_type;
  if (!isWorksheetKind(kind)) return json({ error: 'Najprv nastavte typ nehnuteľnosti v detaile náboru.' }, 422);

  if (!voiceConfigured(hasAudio)) return json({ error: 'Hlasový prepis ešte nie je zapnutý (chýba nastavenie kľúčov na serveri).' }, 503);
  const { error: quota } = await supa.rpc('voice_quota', { p_mandate: id });
  if (quota) return json({ error: friendlyError(quota.message) }, 429);

  try {
    let transcript = redactPersonalNumbers(pasted);
    if (hasAudio) {
      const bytes = new Uint8Array(await audio.arrayBuffer());
      const type = detectAudio(bytes);
      if (!type) return json({ error: 'Nepodporovaný formát záznamu (webm, ogg, mp3, m4a, wav).' }, 415);
      transcript = await transcribe(bytes, type.ext, type.mime, process.env.OPENAI_API_KEY ?? '');
      if (!transcript) return json({ error: 'V zázname sa nepodarilo rozpoznať reč.' }, 422);
    }
    const values = await extractFields(kind, transcript, process.env.ANTHROPIC_API_KEY ?? '');
    return json({ transcript, values });
  } catch {
    return json({ error: 'Prepis sa nepodaril. Skúste to znova o chvíľu.' }, 502);
  }
}
