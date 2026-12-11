import 'server-only';
import { EXTRACTION_SYSTEM, EXTRACTION_TOOL, MAX_TRANSCRIPT_CHARS, extractionPrompt, redactPersonalNumbers, sanitizeExtraction } from './voice';
import type { WorksheetData, WorksheetKind } from './worksheets';

/**
 * Volanie externých služieb pre hlasový záznam. Kľúče sú len v prostredí servera (OPENAI_API_KEY, ANTHROPIC_API_KEY), nikdy v repe ani v prehliadači.
 * Nahrávka ani prepis sa neukladajú a do logov sa nezapisujú. Funkcie berú `fetch` ako parameter kvôli testom.
 */
export type Fetch = typeof fetch;

export const voiceConfigured = (needAudio: boolean): boolean =>
  Boolean(process.env.ANTHROPIC_API_KEY) && (!needAudio || Boolean(process.env.OPENAI_API_KEY));

const TRANSCRIBE_MODEL = () => process.env.OPENAI_TRANSCRIBE_MODEL || 'gpt-4o-transcribe';
const EXTRACT_MODEL = () => process.env.ANTHROPIC_MODEL || 'claude-haiku-5-5';

/** Prepis reči na text (OpenAI, slovenčina). Vráti prepis s vymazanými rodnými číslami. */
export async function transcribe(bytes: Uint8Array, ext: string, mime: string, key: string, doFetch: Fetch = fetch): Promise<string> {
  const form = new FormData();
  form.set('file', new Blob([bytes as BlobPart], { type: mime }), `zaznam.${ext}`);
  form.set('model', TRANSCRIBE_MODEL());
  form.set('language', 'sk');
  form.set('response_format', 'json');
  form.set('prompt', 'Pracovný list nehnuteľnosti: byt, dom, pozemok, izby, výmera, poschodie, kúrenie, parkovanie, Ružomberok.');
  const res = await doFetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST', headers: { authorization: `Bearer ${key}` }, body: form, signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) throw new Error(`transcribe ${res.status}`);
  const json = (await res.json()) as { text?: unknown };
  const text = typeof json.text === 'string' ? json.text.trim() : '';
  return redactPersonalNumbers(text).slice(0, MAX_TRANSCRIPT_CHARS);
}

/** Z prepisu vytiahne hodnoty polí pracovného listu (Claude, nástroj fill_worksheet) a prepustí ich cez prísnú kontrolu. */
export async function extractFields(kind: WorksheetKind, transcript: string, key: string, doFetch: Fetch = fetch): Promise<WorksheetData> {
  const res = await doFetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: EXTRACT_MODEL(), max_tokens: 3000, temperature: 0, system: EXTRACTION_SYSTEM,
      tools: [EXTRACTION_TOOL], tool_choice: { type: 'tool', name: EXTRACTION_TOOL.name },
      messages: [{ role: 'user', content: extractionPrompt(kind, transcript.slice(0, MAX_TRANSCRIPT_CHARS)) }],
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`extract ${res.status}`);
  const json = (await res.json()) as { content?: { type: string; name?: string; input?: { values?: unknown } }[] };
  const block = (json.content ?? []).find((c) => c.type === 'tool_use' && c.name === EXTRACTION_TOOL.name);
  return sanitizeExtraction(kind, block?.input?.values);
}
