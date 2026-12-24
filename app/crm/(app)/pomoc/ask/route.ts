import { requireStaff } from '@/lib/crm/session';
import { isSameOrigin } from '@/lib/crm/same-origin';
import { allowedLinks, pageNote, rateLimited, sanitizeTurns } from '@/lib/crm/assistant';
import { askAssistant } from '@/lib/crm/assistant-api';

export const dynamic = 'force-dynamic';
export const maxDuration = 45;

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/** Otázka pomocníkovi v Pomoci. Model dostane len návod a zoznam stránok pre rolu, nikdy záznamy z databázy. */
export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) return json({ error: 'Neplatná požiadavka.' }, 403);
  const { me } = await requireStaff();
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return json({ error: 'Pomocník nie je nastavený.' }, 503);
  const body = (await request.json().catch(() => null)) as { messages?: unknown; page?: unknown } | null;
  const turns = sanitizeTurns(body?.messages);
  if (!turns) return json({ error: 'Napíšte otázku.' }, 422);
  if (rateLimited(me.id)) return json({ error: 'Dosiahli ste limit otázok za hodinu. Skúste to neskôr.' }, 429);
  try {
    const note = pageNote(me.role, body?.page);
    const withPage = note ? turns.map((t, i) => (i === turns.length - 1 ? { ...t, content: `${note}\n${t.content}` } : t)) : turns;
    const text = await askAssistant(me.role, withPage, key);
    if (!text) return json({ error: 'Odpoveď sa nepodarila. Skúste to znova.' }, 502);
    return json({ text, links: allowedLinks(me.role) });
  } catch (e) {
    console.error('assistant failed:', e instanceof Error ? e.message : 'unknown');
    return json({ error: 'Odpoveď sa nepodarila. Skúste to znova o chvíľu.' }, 502);
  }
}
