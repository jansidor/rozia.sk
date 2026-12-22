import 'server-only';
import { VISIT_SYSTEM, VISIT_TOOL, sanitizeVisit, visitPrompt, type VisitDraft } from './visit';
import { MAX_TRANSCRIPT_CHARS } from './voice';
import { anthropicHeaders, EXTRACT_MODEL, type Fetch } from './voice-api';

/** Zhrnutie obhliadky z prepisu cez Claude (nástroj visit_note). Prepis sa neukladá ani nelogguje. */
export interface SummarySpec { system: string; tool: { readonly name: string } & Record<string, unknown> }

export async function summarizeVisit(transcript: string, key: string, doFetch: Fetch = fetch, spec: SummarySpec = { system: VISIT_SYSTEM, tool: VISIT_TOOL }): Promise<VisitDraft> {
  const res = await doFetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: anthropicHeaders(key),
    body: JSON.stringify({
      model: EXTRACT_MODEL(), max_tokens: 1200, system: spec.system, tools: [spec.tool], tool_choice: { type: 'tool', name: spec.tool.name },
      messages: [{ role: 'user', content: visitPrompt(transcript.slice(0, MAX_TRANSCRIPT_CHARS)) }],
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`visit ${res.status}`);
  const json = (await res.json()) as { content?: { type: string; name?: string; input?: unknown }[] };
  const block = (json.content ?? []).find((c) => c.type === 'tool_use' && c.name === spec.tool.name);
  return sanitizeVisit(block?.input);
}
