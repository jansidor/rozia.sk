import { requireStaff } from '@/lib/crm/session';
import { isSameOrigin } from '@/lib/crm/same-origin';
import { draftAdText } from '@/lib/crm/ad-text-api';
import type { AdFacts } from '@/lib/crm/ad-text';
import { CONDITIONS } from '@/lib/crm/ads';
import { isPropertyType, propertyTypeLabel } from '@/lib/crm/mandate';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/**
 * Návrh popisu inzerátu z údajov vo formulári (aj neuložených). Vráti len text návrhu, nič sa neukladá.
 * Inzerát musí vidieť prihlásený maklér (RLS), do modelu idú len údaje o nehnuteľnosti, nie ulica ani osobné údaje.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  if (!isSameOrigin(request)) return json({ error: 'Neplatná požiadavka.' }, 403);
  const { id } = await params;
  if (!UUID.test(id)) return json({ error: 'Inzerát neexistuje.' }, 404);
  const { supa } = await requireStaff('broker', 'admin');
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return json({ error: 'Návrh popisu nie je nastavený.' }, 503);
  const { data: ad } = await supa.from('crm_listings').select('id').eq('id', id).maybeSingle();
  if (!ad) return json({ error: 'Inzerát neexistuje.' }, 404);
  const form = await request.formData().catch(() => null);
  if (!form) return json({ error: 'Požiadavku sa nepodarilo prečítať.' }, 400);
  const f = (k: string) => String(form.get(k) ?? '');
  const facts: AdFacts = {
    title: f('title'), transaction: f('transaction'), property_type: isPropertyType(f('property_type')) ? propertyTypeLabel(f('property_type')) : '', locality: f('locality'), price: f('price'),
    price_on_request: f('price_on_request') === '1', area_m2: f('area_m2'), land_area_m2: f('land_area_m2'), rooms: f('rooms'),
    floor: f('floor'), condition: CONDITIONS.find((c) => c.value === f('condition'))?.label ?? '', energy_class: f('energy_class'),
  };
  if (!facts.title.trim() || !facts.property_type) return json({ error: 'Doplňte aspoň názov a typ nehnuteľnosti.' }, 422);
  try {
    const text = await draftAdText(facts, key);
    if (!text) return json({ error: 'Návrh sa nepodaril. Skúste to znova.' }, 502);
    return json({ text });
  } catch (e) {
    console.error('ad text failed:', e instanceof Error ? e.message : 'unknown');
    return json({ error: 'Návrh sa nepodaril. Skúste to znova o chvíľu.' }, 502);
  }
}
