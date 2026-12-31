import { requireStaff } from '@/lib/crm/session';
import { isSameOrigin } from '@/lib/crm/same-origin';
import { friendlyError } from '@/lib/crm/errors';
import { voiceConfigured } from '@/lib/crm/voice-api';
import { MAX_CLIENT_TEXT_CHARS, readClientText } from '@/lib/crm/client-text-api';
import { DocxError, MAX_DOCX_BYTES, docxToText } from '@/lib/crm/docx-text';

export const dynamic = 'force-dynamic';
export const maxDuration = 90;

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/**
 * Údaje klienta z vloženého textu alebo Word súboru (.docx). Vyžaduje potvrdený súhlas klienta so spracovaním textu externou službou AI.
 * Text ani súbor sa neukladá a neloguje; vráti sa len návrh údajov, ktorý maklér skontroluje a uloží sám.
 */
export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) return json({ error: 'Neplatná požiadavka.' }, 403);
  const { supa } = await requireStaff('broker', 'admin');
  const form = await request.formData().catch(() => null);
  if (!form) return json({ error: 'Požiadavku sa nepodarilo prečítať.' }, 400);
  if (form.get('consent') !== '1') return json({ error: 'Potvrďte, že klient so spracovaním údajov súhlasil.' }, 400);
  if (!voiceConfigured(false)) return json({ error: 'Čítanie z textu ešte nie je zapnuté (chýba nastavenie kľúča na serveri).' }, 503);

  let text = '';
  const file = form.get('file');
  if (file instanceof File && file.size > 0) {
    if (file.size > MAX_DOCX_BYTES) return json({ error: 'Súbor je príliš veľký (najviac 2 MB).' }, 413);
    try {
      text = docxToText(new Uint8Array(await file.arrayBuffer()));
    } catch (e) {
      if (e instanceof DocxError) return json({ error: e.message }, e.status);
      return json({ error: 'Súbor sa nepodarilo prečítať.' }, 422);
    }
  } else {
    const t = form.get('text');
    text = typeof t === 'string' ? t.trim() : '';
  }
  if (!text) return json({ error: 'Vložte text alebo vyberte Word súbor (.docx). V súbore sa nenašiel žiadny text.' }, 400);
  if (text.length > MAX_CLIENT_TEXT_CHARS) return json({ error: 'Text je príliš dlhý. Vložte len časť s údajmi klienta (najviac 12 000 znakov).' }, 413);

  // Denný limit sa zdieľa s hlasovými záznamami a fotkou občianskeho (voice_quota_new, 30 použití na používateľa).
  const { error: quotaError } = await supa.rpc('voice_quota_new');
  if (quotaError) return json({ error: friendlyError(quotaError.message) }, 429);
  try {
    const values = await readClientText(text, process.env.ANTHROPIC_API_KEY ?? '');
    if (!values || Object.keys(values).length === 0) return json({ error: 'V texte sa nepodarilo nájsť údaje klienta.' }, 422);
    return json({ values });
  } catch (e) {
    console.error('client text failed:', e instanceof Error ? e.message : 'unknown');
    return json({ error: 'Čítanie textu sa nepodarilo. Skúste to znova o chvíľu.' }, 502);
  }
}
