import { requireStaff } from '@/lib/crm/session';
import { isSameOrigin } from '@/lib/crm/same-origin';
import { friendlyError } from '@/lib/crm/errors';
import { transcriptFromForm } from '@/lib/crm/voice-api';
import { summarizeVisit } from '@/lib/crm/visit-api';
import { CALL_SYSTEM, CALL_TOOL } from '@/lib/crm/call';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/**
 * Poznámky z hovoru (hlas alebo vložený text) → zhrnutie a návrh ďalšieho kroku. Nič sa neukladá, výsledok je návrh pre makléra.
 * Denný limit zdieľa s ostatnými hlasovými prepismi (voice_quota_new). Klienta musí makléra vidieť (RLS).
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  if (!isSameOrigin(request)) return json({ error: 'Neplatná požiadavka.' }, 403);
  const { id } = await params;
  if (!UUID.test(id)) return json({ error: 'Klient neexistuje.' }, 404);
  const { supa } = await requireStaff('broker', 'admin');
  const form = await request.formData().catch(() => null);
  if (!form) return json({ error: 'Požiadavku sa nepodarilo prečítať.' }, 400);
  const { data: client } = await supa.from('clients').select('id, anonymized_at').eq('id', id).maybeSingle();
  if (!client || client.anonymized_at) return json({ error: 'Klient neexistuje.' }, 404);
  const res = await transcriptFromForm(form, async () => {
    const { error } = await supa.rpc('voice_quota_new');
    return error ? friendlyError(error.message) : null;
  });
  if ('error' in res) return json({ error: res.error }, res.status);
  try {
    const v = await summarizeVisit(res.transcript, process.env.ANTHROPIC_API_KEY ?? '', fetch, { system: CALL_SYSTEM, tool: CALL_TOOL });
    if (!v.summary) return json({ error: 'Z poznámok sa nepodarilo urobiť zhrnutie.' }, 422);
    return json({ transcript: res.transcript, values: v });
  } catch (e) {
    console.error('call summary failed:', e instanceof Error ? e.message : 'unknown');
    return json({ error: 'Zhrnutie sa nepodarilo. Skúste to znova o chvíľu.' }, 502);
  }
}
