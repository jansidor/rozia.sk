/*
 * Koncepty rozpísaných formulárov v prehliadači makléra (localStorage).
 * Pravidlá: koncept patrí jednému používateľovi (id v kľúči), platí krátko (TTL), citlivé polia
 * (rodné číslo, čísla dokladov, IBAN, heslá, súbory, skryté polia) sa neukladajú nikdy,
 * po odhlásení sa zmažú všetky koncepty.
 */

export const DRAFT_PREFIX = 'rozia:draft:';
/** Koncept platí 8 hodín, potom sa zahodí. */
export const DRAFT_TTL_MS = 8 * 60 * 60 * 1000;
/** Odoslaný koncept sa drží, kým sa nezistí, či uloženie prešlo (pozri `shouldOffer`). */
export type DraftValues = Record<string, string[]>;
export interface Draft { v: 1; at: number; submittedAt?: number; path?: string; lost?: boolean; values: DraftValues }

/** Názvy polí, ktoré sa do úložiska nikdy nedostanú. */
const SENSITIVE = /(rodn|birth|\brc\b|^rc_|_rc$|id_?(card|no|num)|cislo_?(op|dokl|pas)|\bop\b|doklad|passport|pasu|iban|\bpin\b|pass(word)?|heslo|token|secret|kluc|key|card|karta|swift|account|ucet|dob(_|$)|datum_nar|narod)/i;
const SKIP_TYPES = new Set(['password', 'file', 'hidden', 'submit', 'button', 'reset', 'image']);

export function isSensitiveName(name: string): boolean {
  return SENSITIVE.test(name);
}

export function draftKey(userId: string, formId: string): string {
  return `${DRAFT_PREFIX}${userId}:${formId}`;
}

export function isDraftKeyOf(key: string, userId: string): boolean {
  return key.startsWith(`${DRAFT_PREFIX}${userId}:`);
}

export function isStorable(name: string, type: string, optOut = false): boolean {
  return Boolean(name) && !optOut && !SKIP_TYPES.has(type) && !isSensitiveName(name) && name !== 'token';
}

export function buildDraft(values: DraftValues, now: number, submittedAt?: number, path?: string): Draft | null {
  const filled = Object.values(values).some((v) => v.some((x) => x.trim() !== ''));
  if (!filled) return null;
  return { v: 1, at: now, ...(submittedAt ? { submittedAt, ...(path ? { path } : {}) } : {}), values };
}

export function parseDraft(raw: string | null, now: number): Draft | null {
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as Draft;
    if (d?.v !== 1 || typeof d.at !== 'number' || typeof d.values !== 'object' || d.values === null) return null;
    if (now - d.at > DRAFT_TTL_MS || d.at > now + 60_000) return null;
    return d;
  } catch {
    return null;
  }
}

export interface PageState { path: string; failed: boolean; ok: boolean }

/** Odoslaný koncept sa pri otvorení tej istej stránky bez „ok“ berie ako neistý (prerušené odoslanie): ponúkne sa. */
function uncertain(d: Draft, p: PageState): boolean {
  return d.path !== undefined && d.path === p.path && !p.ok;
}

/**
 * Ponúknuť obnovu? Neodoslaný koncept áno. Odoslaný, ak sa vrátila stránka s chybou, prihlasovacia stránka
 * (relácia vypršala) alebo tá istá stránka bez potvrdenia (prerušené odoslanie); inak uloženie prešlo.
 */
export function shouldOffer(d: Draft, p: PageState): boolean {
  return d.submittedAt === undefined || p.failed || d.lost === true || uncertain(d, p);
}

/** Môže sa odoslaný koncept zmazať na tejto stránke? Nie, ak je neistý alebo stratený. */
export function isSettled(d: Draft, p: PageState): boolean {
  return d.submittedAt !== undefined && d.lost !== true && !p.failed && !uncertain(d, p);
}

/** Prihlasovacia stránka: odoslané koncepty označí ako „stratené“ (relácia vypršala pri odoslaní), aby sa po prihlásení ponúkli. */
export function markLost(raw: string | null, now: number): string | null {
  const d = parseDraft(raw, now);
  if (!d || d.submittedAt === undefined) return null;
  return JSON.stringify({ ...d, lost: true });
}
