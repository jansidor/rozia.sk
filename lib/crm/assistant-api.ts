import 'server-only';
import { ASSISTANT_SYSTEM, sanitizeAnswer, type Turn } from './assistant';
import type { StaffRole } from './nav';
import { anthropicHeaders, EXTRACT_MODEL, type Fetch } from './voice-api';

/** Odpoveď pomocníka cez Claude (ANTHROPIC_API_KEY je len na serveri). Systémový návod sa kešuje. */
export async function askAssistant(role: StaffRole, turns: Turn[], key: string, doFetch: Fetch = fetch): Promise<string> {
  const res = await doFetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: anthropicHeaders(key),
    body: JSON.stringify({
      model: EXTRACT_MODEL(), max_tokens: 1000,
      system: [{ type: 'text', text: ASSISTANT_SYSTEM(role), cache_control: { type: 'ephemeral' } }],
      messages: turns,
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`assistant ${res.status}`);
  const json = (await res.json()) as { content?: { type: string; text?: string }[] };
  return sanitizeAnswer((json.content ?? []).filter((c) => c.type === 'text').map((c) => c.text ?? '').join('\n'));
}
