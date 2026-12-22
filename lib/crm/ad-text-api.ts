import 'server-only';
import { AD_TEXT_SYSTEM, adTextPrompt, sanitizeAdText, type AdFacts } from './ad-text';
import { anthropicHeaders, EXTRACT_MODEL, type Fetch } from './voice-api';

/** Návrh popisu inzerátu cez Claude (ANTHROPIC_API_KEY je len na serveri). */
export async function draftAdText(facts: AdFacts, key: string, doFetch: Fetch = fetch): Promise<string> {
  const res = await doFetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: anthropicHeaders(key),
    body: JSON.stringify({ model: EXTRACT_MODEL(), max_tokens: 1200, system: AD_TEXT_SYSTEM, messages: [{ role: 'user', content: adTextPrompt(facts) }] }),
    signal: AbortSignal.timeout(45_000),
  });
  if (!res.ok) throw new Error(`ad-text ${res.status}`);
  const json = (await res.json()) as { content?: { type: string; text?: string }[] };
  return sanitizeAdText((json.content ?? []).filter((c) => c.type === 'text').map((c) => c.text ?? '').join('\n'));
}
