import { requireStaff } from '@/lib/crm/session';
import { friendlyError } from '@/lib/crm/errors';
import { extractNewMandate, transcriptFromForm } from '@/lib/crm/voice-api';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/** Hlasový záznam pri novom nábore (ešte nemá ID): prepis a návrh formulára Nový nábor. Nahrávka sa neukladá, nábor sa nezakladá, kým maklér návrh neskontroluje. */
export async function POST(request: Request): Promise<Response> {
  const origin = request.headers.get('origin');
  if (!origin || new URL(origin).host !== new URL(request.url).host) return json({ error: 'Neplatná požiadavka.' }, 403);
  const { supa } = await requireStaff('broker', 'admin');
  const form = await request.formData().catch(() => null);
  if (!form) return json({ error: 'Požiadavku sa nepodarilo prečítať.' }, 400);
  const res = await transcriptFromForm(form, async () => {
    const { error } = await supa.rpc('voice_quota_new');
    return error ? friendlyError(error.message) : null;
  });
  if ('error' in res) return json({ error: res.error }, res.status);
  try {
    return json({ transcript: res.transcript, values: await extractNewMandate(res.transcript, process.env.ANTHROPIC_API_KEY ?? '') });
  } catch (e) {
    console.error('voice extract failed:', e instanceof Error ? e.message : 'unknown');
    return json({ error: 'Prepis sa nepodaril. Skúste to znova o chvíľu.' }, 502);
  }
}
