import 'server-only';
import { ID_PHOTO_SYSTEM, ID_PHOTO_TOOL, MAX_ID_PHOTO_BYTES, detectImage, sanitizeIdDraft, type IdDraft } from './id-photo';
import { EXTRACT_MODEL, anthropicHeaders, extractError, type Fetch } from './voice-api';

/**
 * Fotka občianskeho preukazu → návrh údajov klienta (Claude, vision). Kľúč je len v prostredí servera.
 * Fotka sa nikam neukladá a do logov sa nezapisuje (loguje sa len stavový kód a typ chyby). Funkcia berie `fetch` kvôli testom.
 */
export async function readIdPhoto(bytes: Uint8Array, mime: string, key: string, doFetch: Fetch = fetch): Promise<IdDraft | null> {
  const res = await doFetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: anthropicHeaders(key),
    body: JSON.stringify({
      model: EXTRACT_MODEL(), max_tokens: 600, system: ID_PHOTO_SYSTEM,
      tools: [ID_PHOTO_TOOL], tool_choice: { type: 'tool', name: ID_PHOTO_TOOL.name },
      messages: [{ role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: mime, data: Buffer.from(bytes).toString('base64') } },
        { type: 'text', text: 'Prečítaj údaje z tohto občianskeho preukazu.' },
      ] }],
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(await extractError(res));
  const json = (await res.json()) as { content?: { type: string; name?: string; input?: unknown }[] };
  const block = (json.content ?? []).find((c) => c.type === 'tool_use' && c.name === ID_PHOTO_TOOL.name);
  return sanitizeIdDraft(block?.input);
}

export { MAX_ID_PHOTO_BYTES, detectImage };
