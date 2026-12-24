import { requireStaff } from '@/lib/crm/session';
import { isSameOrigin } from '@/lib/crm/same-origin';
import { friendlyError } from '@/lib/crm/errors';
import { voiceConfigured } from '@/lib/crm/voice-api';
import { MAX_ID_PHOTO_BYTES, detectImage, readIdPhoto } from '@/lib/crm/id-photo-api';

export const dynamic = 'force-dynamic';
export const maxDuration = 90;

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/**
 * Údaje klienta z fotky občianskeho preukazu. Vyžaduje potvrdený súhlas klienta so spracovaním fotky externou službou AI.
 * Fotka sa neukladá a neloguje; vráti sa len návrh mena, adresy a dátumu narodenia, ktorý maklér skontroluje a uloží sám.
 */
export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) return json({ error: 'Neplatná požiadavka.' }, 403);
  const { supa } = await requireStaff('broker', 'admin');
  const form = await request.formData().catch(() => null);
  if (!form) return json({ error: 'Požiadavku sa nepodarilo prečítať.' }, 400);
  if (form.get('consent') !== '1') return json({ error: 'Potvrďte, že klient so spracovaním fotky súhlasil.' }, 400);
  const photo = form.get('photo');
  if (!(photo instanceof File) || photo.size === 0) return json({ error: 'Vyberte fotku občianskeho preukazu.' }, 400);
  if (photo.size > MAX_ID_PHOTO_BYTES) return json({ error: 'Fotka je príliš veľká.' }, 413);
  if (!voiceConfigured(false)) return json({ error: 'Čítanie z fotky ešte nie je zapnuté (chýba nastavenie kľúča na serveri).' }, 503);
  const bytes = new Uint8Array(await photo.arrayBuffer());
  const type = detectImage(bytes);
  if (!type) return json({ error: 'Nepodporovaný formát fotky (jpeg, png, webp).' }, 415);
  // Denný limit sa zdieľa s hlasovými záznamami (voice_quota_new, 30 použití na používateľa).
  const { error: quotaError } = await supa.rpc('voice_quota_new');
  if (quotaError) return json({ error: friendlyError(quotaError.message) }, 429);
  try {
    const values = await readIdPhoto(bytes, type.mime, process.env.ANTHROPIC_API_KEY ?? '');
    if (!values) return json({ error: 'Na fotke sa nepodarilo rozpoznať občiansky preukaz. Odfoťte ho celý, zo svetla, bez odleskov.' }, 422);
    if (!values.full_name && !values.address && !values.birth_date) return json({ error: 'Z fotky sa nepodarilo prečítať žiadny údaj. Skúste ostrejšiu fotku.' }, 422);
    return json({ values });
  } catch (e) {
    console.error('id photo failed:', e instanceof Error ? e.message : 'unknown');
    return json({ error: 'Čítanie z fotky sa nepodarilo. Skúste to znova o chvíľu.' }, 502);
  }
}
