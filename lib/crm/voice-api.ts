import 'server-only';
import {
  CONTRACT_SYSTEM, CONTRACT_TOOL, contractPrompt, type ContractVoiceField,
  EXTRACTION_SYSTEM, EXTRACTION_TOOL, MAX_AUDIO_BYTES, MAX_TRANSCRIPT_CHARS, NEW_MANDATE_SYSTEM, NEW_MANDATE_TOOL, detectAudio, extractionPrompt, newMandatePrompt,
  redactPersonalNumbers, sanitizeExtraction, sanitizeNewMandate, type NewMandateDraft,
} from './voice';
import type { WorksheetData, WorksheetKind } from './worksheets';

/**
 * Volanie externých služieb pre hlasový záznam. Kľúče sú len v prostredí servera (OPENAI_API_KEY, ANTHROPIC_API_KEY), nikdy v repe ani v prehliadači.
 * Nahrávka ani prepis sa neukladajú a do logov sa nezapisujú. Funkcie berú `fetch` ako parameter kvôli testom.
 */
export type Fetch = typeof fetch;

export const voiceConfigured = (needAudio: boolean): boolean =>
  Boolean(process.env.ANTHROPIC_API_KEY) && (!needAudio || Boolean(process.env.OPENAI_API_KEY));

const TRANSCRIBE_MODEL = () => process.env.OPENAI_TRANSCRIBE_MODEL || 'gpt-4o-transcribe';
export const EXTRACT_MODEL = () => process.env.ANTHROPIC_MODEL || 'claude-haiku-5-5';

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
  if (!res.ok) {
    // Do logu ide len stavový kód a kód chyby poskytovateľa (napr. invalid_api_key, insufficient_quota, model_not_found), nikdy obsah nahrávky.
    const detail = (await res.json().catch(() => null)) as { error?: { code?: unknown; type?: unknown } } | null;
    const code = String(detail?.error?.code ?? detail?.error?.type ?? '').replace(/[^\w.-]/g, '').slice(0, 60);
    throw new Error(`transcribe ${res.status}${code ? ` ${code}` : ''}`);
  }
  const json = (await res.json()) as { text?: unknown };
  const text = typeof json.text === 'string' ? json.text.trim() : '';
  return redactPersonalNumbers(text).slice(0, MAX_TRANSCRIPT_CHARS);
}

/** Hlavičky Anthropic; kľúč nepriradený k jednému workspace vyžaduje ANTHROPIC_WORKSPACE_ID (wrkspc_..., nie je tajný). */
export function anthropicHeaders(key: string): Record<string, string> {
  const h: Record<string, string> = { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' };
  const ws = process.env.ANTHROPIC_WORKSPACE_ID?.trim();
  if (ws) h['anthropic-workspace-id'] = ws;
  return h;
}

/** Chyba extrakcie do logu: stavový kód a typ chyby poskytovateľa, nikdy obsah nahrávky. */
export async function extractError(res: Response): Promise<string> {
  const detail = (await res.json().catch(() => null)) as { error?: { type?: unknown; message?: unknown } } | null;
  const type = String(detail?.error?.type ?? '').replace(/[^\w.-]/g, '').slice(0, 40);
  const msg = String(detail?.error?.message ?? '').replace(/[^\w .,:'"()\-/]/g, '').slice(0, 120);
  return `extract ${res.status}${type ? ` ${type}` : ''}${msg ? ` ${msg}` : ''}`;
}

/** Z prepisu vytiahne hodnoty polí pracovného listu (Claude, nástroj fill_worksheet) a prepustí ich cez prísnú kontrolu. */
export async function extractFields(kind: WorksheetKind, transcript: string, key: string, doFetch: Fetch = fetch): Promise<WorksheetData> {
  const res = await doFetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: anthropicHeaders(key),
    body: JSON.stringify({
      model: EXTRACT_MODEL(), max_tokens: 3000, system: EXTRACTION_SYSTEM,
      tools: [EXTRACTION_TOOL], tool_choice: { type: 'tool', name: EXTRACTION_TOOL.name },
      messages: [{ role: 'user', content: extractionPrompt(kind, transcript.slice(0, MAX_TRANSCRIPT_CHARS)) }],
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(await extractError(res));
  const json = (await res.json()) as { stop_reason?: string; content?: { type: string; name?: string; input?: { values?: unknown } }[] };
  const block = (json.content ?? []).find((c) => c.type === 'tool_use' && c.name === EXTRACTION_TOOL.name);
  // Diagnostika bez obsahu nahrávky: tvar odpovede a počet kľúčov.
  const raw = block?.input?.values;
  console.info('voice extract:', json.stop_reason ?? '?', 'tool' + (block ? '' : ' MISSING'), raw && typeof raw === 'object' ? Object.keys(raw).length : 0, 'keys');
  return sanitizeExtraction(kind, block?.input?.values);
}

/** Z prepisu vytiahne návrh formulára Nový nábor (typ, transakcia, klient, adresa, kataster). */
export async function extractNewMandate(transcript: string, key: string, doFetch: Fetch = fetch): Promise<NewMandateDraft> {
  const res = await doFetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: anthropicHeaders(key),
    body: JSON.stringify({
      model: EXTRACT_MODEL(), max_tokens: 1500, system: NEW_MANDATE_SYSTEM,
      tools: [NEW_MANDATE_TOOL], tool_choice: { type: 'tool', name: NEW_MANDATE_TOOL.name },
      messages: [{ role: 'user', content: newMandatePrompt(transcript.slice(0, MAX_TRANSCRIPT_CHARS)) }],
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(await extractError(res));
  const json = (await res.json()) as { content?: { type: string; name?: string; input?: { values?: unknown } }[] };
  const block = (json.content ?? []).find((c) => c.type === 'tool_use' && c.name === NEW_MANDATE_TOOL.name);
  return sanitizeNewMandate(block?.input?.values);
}

/** Z prepisu vytiahne surové hodnoty polí zmluvy (Claude, nástroj fill_contract); prísnu kontrolu robí sanitizeVoiceFields. */
export async function extractContractValues(fields: ContractVoiceField[], transcript: string, todayIso: string, key: string, doFetch: Fetch = fetch): Promise<unknown> {
  const res = await doFetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: anthropicHeaders(key),
    body: JSON.stringify({
      model: EXTRACT_MODEL(), max_tokens: 2000, system: CONTRACT_SYSTEM,
      tools: [CONTRACT_TOOL], tool_choice: { type: 'tool', name: CONTRACT_TOOL.name },
      messages: [{ role: 'user', content: contractPrompt(fields, transcript.slice(0, MAX_TRANSCRIPT_CHARS), todayIso) }],
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(await extractError(res));
  const json = (await res.json()) as { content?: { type: string; name?: string; input?: { values?: unknown } }[] };
  return (json.content ?? []).find((c) => c.type === 'tool_use' && c.name === CONTRACT_TOOL.name)?.input?.values;
}

export type TranscriptResult = { transcript: string } | { error: string; status: number };

/**
 * Spoločný začiatok hlasových požiadaviek: kontrola vstupu (nahrávka so súhlasom alebo vložený text), nastavenia kľúčov,
 * denného limitu (`quota` vráti text chyby alebo null) a prepis nahrávky. Nahrávka ani prepis sa nikam neukladajú.
 */
export async function transcriptFromForm(form: FormData, quota: () => Promise<string | null>): Promise<TranscriptResult> {
  const audio = form.get('audio');
  const pasted = String(form.get('transcript') ?? '').trim();
  const hasAudio = audio instanceof File && audio.size > 0;
  if (!hasAudio && !pasted) return { error: 'Nahrajte záznam alebo vložte text.', status: 400 };
  if (hasAudio && form.get('consent') !== '1') return { error: 'Potvrďte, že klient so záznamom súhlasil.', status: 400 };
  if (hasAudio && audio.size > MAX_AUDIO_BYTES) return { error: 'Záznam je väčší ako 4 MB (približne 15 minút). Nahrajte kratší.', status: 413 };
  if (pasted.length > MAX_TRANSCRIPT_CHARS) return { error: 'Text je príliš dlhý.', status: 413 };
  if (!voiceConfigured(hasAudio)) return { error: 'Hlasový prepis ešte nie je zapnutý (chýba nastavenie kľúčov na serveri).', status: 503 };
  const bytes = hasAudio ? new Uint8Array(await audio.arrayBuffer()) : null;
  const type = bytes ? detectAudio(bytes) : null;
  if (bytes && !type) return { error: 'Nepodporovaný formát záznamu (webm, ogg, mp3, m4a, wav).', status: 415 };
  const denied = await quota();
  if (denied) return { error: denied, status: 429 };
  try {
    const transcript = bytes && type ? await transcribe(bytes, type.ext, type.mime, process.env.OPENAI_API_KEY ?? '') : redactPersonalNumbers(pasted);
    return transcript ? { transcript } : { error: 'V zázname sa nepodarilo rozpoznať reč.', status: 422 };
  } catch (e) {
    console.error('voice transcribe failed:', e instanceof Error ? e.message : 'unknown');
    return { error: 'Prepis sa nepodaril. Skúste to znova o chvíľu.', status: 502 };
  }
}
