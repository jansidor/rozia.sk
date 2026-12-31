import 'server-only';
import { CLIENT_TEXT_SYSTEM, CLIENT_TEXT_TOOL, MAX_CLIENT_TEXT_CHARS, redactForClientText, sanitizeClientDraft, type ClientDraft } from './client-text';
import { EXTRACT_MODEL, anthropicHeaders, extractError, type Fetch } from './voice-api';

/**
 * Text → návrh údajov klienta (Claude). Kľúč je len v prostredí servera. Text sa neukladá a do logov sa nezapisuje
 * (loguje sa len stavový kód a typ chyby); rodné čísla a čísla dokladov sa vymažú ešte pred odoslaním.
 */
export async function readClientText(text: string, key: string, doFetch: Fetch = fetch): Promise<ClientDraft | null> {
  const res = await doFetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: anthropicHeaders(key),
    body: JSON.stringify({
      model: EXTRACT_MODEL(), max_tokens: 600, system: CLIENT_TEXT_SYSTEM,
      tools: [CLIENT_TEXT_TOOL], tool_choice: { type: 'tool', name: CLIENT_TEXT_TOOL.name },
      messages: [{ role: 'user', content: `Text:\n"""\n${redactForClientText(text).slice(0, MAX_CLIENT_TEXT_CHARS)}\n"""` }],
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(await extractError(res));
  const json = (await res.json()) as { content?: { type: string; name?: string; input?: unknown }[] };
  const block = (json.content ?? []).find((c) => c.type === 'tool_use' && c.name === CLIENT_TEXT_TOOL.name);
  return sanitizeClientDraft(block?.input);
}

export { MAX_CLIENT_TEXT_CHARS };
