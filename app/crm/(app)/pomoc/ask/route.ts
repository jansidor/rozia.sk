import { requireStaff } from '@/lib/crm/session';
import { isSameOrigin } from '@/lib/crm/same-origin';
import { allowedLinks, pageNote, rateLimited, sanitizeTurns } from '@/lib/crm/assistant';
import { askAssistant } from '@/lib/crm/assistant-api';
import { firstNameOf } from '@/lib/crm/meniny';
import { loadNameMasker } from '@/lib/crm/client-names-load';
import { NAME_WARNING } from '@/lib/crm/client-names';

export const dynamic = 'force-dynamic';
export const maxDuration = 45;

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/** Otázka pomocníkovi v Pomoci. Model dostane návod a zoznam stránok pre rolu. Makléri a admin mu môžu dať aj nástroje na inzeráty: hľadá a navrhuje zmenu, ktorú potvrdí človek (pomoc/zmena). */
export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) return json({ error: 'Neplatná požiadavka.' }, 403);
  const { me, supa } = await requireStaff();
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return json({ error: 'Pomocník nie je nastavený.' }, 503);
  const body = (await request.json().catch(() => null)) as { messages?: unknown; page?: unknown } | null;
  const turns = sanitizeTurns(body?.messages);
  if (!turns) return json({ error: 'Napíšte otázku.' }, 422);
  if (rateLimited(me.id)) return json({ error: 'Dosiahli ste limit otázok za hodinu. Skúste to neskôr.' }, 429);
  try {
    // Mená klientov sa nahradia označením podľa nehnuteľnosti ešte pred odoslaním k AI; maklér dostane upozornenie.
    const mask = await loadNameMasker(supa);
    let hits = 0;
    const masked = turns.map((t) => { const m = mask(t.content); if (t.role === 'user') hits += m.hits; return { ...t, content: m.text }; });
    const note = pageNote(me.role, body?.page);
    const withPage = note ? masked.map((t, i) => (i === masked.length - 1 ? { ...t, content: `${note}\n${t.content}` } : t)) : masked;
    const { text, proposals } = await askAssistant(me.role, withPage, key, { supa, userId: me.id, isAdmin: me.role === 'admin', firstName: firstNameOf(me.fullName), mask });
    if (!text && proposals.length === 0) return json({ error: 'Odpoveď sa nepodarila. Skúste to znova.' }, 502);
    return json({ text: text || 'Pripravil som návrh zmeny, skontrolujte ho a potvrďte.', links: allowedLinks(me.role), proposals, ...(hits > 0 ? { warning: NAME_WARNING } : {}) });
  } catch (e) {
    console.error('assistant failed:', e instanceof Error ? e.message : 'unknown');
    return json({ error: 'Odpoveď sa nepodarila. Skúste to znova o chvíľu.' }, 502);
  }
}
