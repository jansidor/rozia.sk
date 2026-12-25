import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ASSISTANT_SYSTEM, sanitizeAnswer, type Turn } from './assistant';
import { AD_COLUMNS, type Ad } from './ads';
import { adSummary, buildChange, canEditListings, isUuid, LISTING_TOOLS, sanitizeChange, searchFilters, type Proposal } from './assistant-listings';
import type { StaffRole } from './nav';
import { anthropicHeaders, EXTRACT_MODEL, type Fetch } from './voice-api';

/** Kontext prihláseného používateľa: databázový klient s jeho právami (RLS) a jeho id. */
export interface AssistantCtx { supa: SupabaseClient; userId: string; isAdmin: boolean }
export interface AssistantReply { text: string; proposals: Proposal[] }

type Block = { type: string; text?: string; id?: string; name?: string; input?: Record<string, unknown> };
type Msg = { role: 'user' | 'assistant'; content: string | unknown[] };

const MAX_ROUNDS = 5;

/** Vykoná nástroj modelu. Čítanie ide cez klienta používateľa, takže model vidí len inzeráty, ktoré smie vidieť on. */
async function runTool(b: Block, ctx: AssistantCtx, proposals: Proposal[]): Promise<{ content: string; is_error?: boolean }> {
  const input = b.input ?? {};
  if (b.name === 'find_listings') {
    let q = ctx.supa.from('crm_listings').select(AD_COLUMNS).neq('status', 'stiahnuty');
    const filters = searchFilters(input.query);
    if (filters.length === 0) return { content: 'Zadaj aspoň jedno slovo z názvu, obce alebo ulice.', is_error: true };
    for (const f of filters) q = q.or(f);
    const { data, error } = await q.order('updated_at', { ascending: false }).limit(6);
    if (error) return { content: 'Hľadanie sa nepodarilo.', is_error: true };
    const rows = (data ?? []) as unknown as Ad[];
    if (rows.length === 0) return { content: 'Nenašiel sa žiadny inzerát. Skús iné slovo, alebo povedz používateľovi, že inzerát nevidíš.' };
    return { content: JSON.stringify(rows.map((a) => adSummary(a, ctx.isAdmin || a.broker_id === ctx.userId))) };
  }
  if (b.name === 'propose_listing_change') {
    if (!isUuid(input.listing_id)) return { content: 'Neplatné id inzerátu.', is_error: true };
    const change = sanitizeChange(input);
    if (!change) return { content: 'Chýba zmena.', is_error: true };
    const { data } = await ctx.supa.from('crm_listings').select(AD_COLUMNS).eq('id', input.listing_id).maybeSingle();
    const ad = data as unknown as Ad | null;
    if (!ad) return { content: 'Inzerát neexistuje alebo ho používateľ nevidí.', is_error: true };
    if (!ctx.isAdmin && ad.broker_id !== ctx.userId) return { content: 'Tento inzerát používateľ nemôže meniť, patrí inému maklérovi. Povedz mu to.', is_error: true };
    const built = buildChange(ad, change);
    if ('error' in built) return { content: built.error, is_error: true };
    if (proposals.some((p) => p.id === ad.id)) proposals.splice(proposals.findIndex((p) => p.id === ad.id), 1);
    proposals.push({ id: ad.id, title: ad.title, change, lines: built.lines });
    return { content: 'Návrh sa zobrazil používateľovi s tlačidlom na potvrdenie. Zatiaľ nie je uložený. Stručne povedz, čo sa zmení, a že to treba potvrdiť tlačidlom.' };
  }
  return { content: 'Neznámy nástroj.', is_error: true };
}

/** Odpoveď pomocníka cez Claude (ANTHROPIC_API_KEY je len na serveri). Makléri a admin môžu cez nástroje hľadať a navrhovať zmeny inzerátov. */
export async function askAssistant(role: StaffRole, turns: Turn[], key: string, ctx?: AssistantCtx, doFetch: Fetch = fetch): Promise<AssistantReply> {
  const tools = ctx && canEditListings(role) ? LISTING_TOOLS : undefined;
  const messages: Msg[] = [...turns];
  const proposals: Proposal[] = [];
  let text = '';
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const res = await doFetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: anthropicHeaders(key),
      body: JSON.stringify({
        model: EXTRACT_MODEL(), max_tokens: 1000,
        system: [{ type: 'text', text: ASSISTANT_SYSTEM(role), cache_control: { type: 'ephemeral' } }],
        messages,
        ...(tools ? { tools } : {}),
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`assistant ${res.status}`);
    const json = (await res.json()) as { content?: Block[]; stop_reason?: string };
    const content = json.content ?? [];
    text = content.filter((c) => c.type === 'text').map((c) => c.text ?? '').join('\n');
    const uses = content.filter((c) => c.type === 'tool_use');
    if (json.stop_reason !== 'tool_use' || uses.length === 0 || !ctx) break;
    const results = [];
    for (const u of uses) results.push({ type: 'tool_result', tool_use_id: u.id, ...(await runTool(u, ctx, proposals)) });
    messages.push({ role: 'assistant', content }, { role: 'user', content: results });
  }
  return { text: sanitizeAnswer(text), proposals };
}
