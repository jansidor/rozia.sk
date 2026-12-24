/**
 * Oznamy, spoločný chat a súkromné správy (migrácia 0076): čisté funkcie, bez prístupu do databázy.
 * Kontrola citlivých údajov je len upozornenie pre človeka (nie zámer ich zablokovať natvrdo): správu s heslom alebo rodným číslom
 * aplikácia nepošle, kým odosielateľ nepotvrdí, že to naozaj chce.
 */
export const CHAT_MAX = 2000;
export const ANNOUNCE_TITLE_MAX = 120;
export const ANNOUNCE_BODY_MAX = 4000;
/**
 * Ako často okno dopytuje nové správy. Každý dopyt je jedno volanie funkcie na Verceli (Hobby: podľa dokumentácie 1 milión volaní mesačne,
 * cenník uvádza 100 tisíc, preto počítame s tou nižšou hodnotou), preto sa dopytuje len, kým používateľ niečo robí:
 *  - Prehľad: každých 90 s do 5 minút od poslednej aktivity, potom sa prestane (obnoví sa pri ďalšej aktivite),
 *  - otvorená konverzácia: každých 10 s do 2 minút od poslednej aktivity, potom 60 s, po 10 minútach nečinnosti sa prestane.
 * Skrytá karta nedopytuje nikdy. Vráti čakanie v ms, alebo null = nedopytovať.
 */
export type PollPace = 'dashboard' | 'thread';
export function pollDelay(pace: PollPace, idleMs: number): number | null {
  const min = 60_000;
  if (pace === 'dashboard') return idleMs < 5 * min ? 90_000 : null;
  if (idleMs < 2 * min) return 10_000;
  if (idleMs < 10 * min) return 60_000;
  return null;
}

export type SensitiveKind = 'rodne-cislo' | 'heslo' | 'karta';
export interface SensitiveHit { kind: SensitiveKind; label: string }

const LABEL: Record<SensitiveKind, string> = { 'rodne-cislo': 'rodné číslo', heslo: 'heslo alebo prístupový kód', karta: 'číslo platobnej karty' };

/** Dátum v rodnom čísle: mesiac 01 až 12, ženy +50, a od 2004 aj +20 (21 až 32, 71 až 82); deň 01 až 31. */
function plausibleBirthDate(mm: number, dd: number): boolean {
  const month = mm > 50 ? mm - 50 : mm;
  const m = month > 20 ? month - 20 : month;
  return m >= 1 && m <= 12 && dd >= 1 && dd <= 31;
}

function hasRodneCislo(t: string): boolean {
  for (const m of t.matchAll(/(?<!\d)(\d{2})(\d{2})(\d{2})\s*(\/)?\s*(\d{3,4})(?!\d)/g)) {
    const [, , mm, dd, slash, tail] = m;
    if (!plausibleBirthDate(Number(mm), Number(dd))) continue;
    if (slash) return true;
    // Bez lomky len 10-ciferné číslo deliteľné 11 (inak by sa chytalo každé šesť- až desaťmiestne číslo).
    if (tail && tail.length === 4 && BigInt(`${m[1]}${mm}${dd}${tail}`) % 11n === 0n) return true;
  }
  return false;
}

function luhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return sum % 10 === 0;
}

function hasCard(t: string): boolean {
  for (const m of t.matchAll(/(?<![\d])\d(?:[ -]?\d){12,18}(?![\d])/g)) {
    const digits = m[0].replace(/\D/g, '');
    if (digits.length >= 13 && digits.length <= 19 && luhn(digits)) return true;
  }
  return false;
}

/** „heslo: abc123“, „heslo je abc123“, „password=…“, „pin 1234“, „prístupový kód: …“. */
const PASSWORD = /(?:^|[^\p{L}])(?:heslo|hesla|heslom|password|passwd|pwd|pin|pin\s*kód|prístupový\s+kód)\s*(?:[:=]|je|bolo|[-–])\s*\S{3,}|(?:^|[^\p{L}])pin\s+\d{4,}/iu;

/** Čo v texte vyzerá ako heslo, rodné číslo alebo číslo karty. Prázdne pole = nič podozrivé. */
export function sensitiveHits(text: string): SensitiveHit[] {
  const t = String(text ?? '');
  const out: SensitiveKind[] = [];
  if (hasRodneCislo(t)) out.push('rodne-cislo');
  if (PASSWORD.test(t)) out.push('heslo');
  if (hasCard(t)) out.push('karta');
  return out.map((kind) => ({ kind, label: LABEL[kind] }));
}

/** Veta upozornenia pre odosielateľa, alebo null. */
export function sensitiveWarning(text: string): string | null {
  const hits = sensitiveHits(text);
  if (hits.length === 0) return null;
  const what = hits.map((h) => h.label).join(', ');
  return `Správa vyzerá, že obsahuje ${what}. Také údaje sa do chatu nepíšu: správu si môže prečítať viac ľudí a zostane uložená. Skutočne ju chcete poslať?`;
}

export type TextProblem = string | null;

export function messageProblem(v: string, max = CHAT_MAX): TextProblem {
  const t = v.trim();
  if (t.length < 1) return 'Napíšte správu.';
  if (t.length > max) return `Správa môže mať najviac ${max} znakov.`;
  return null;
}

export function announcementProblem(title: string, body: string): TextProblem {
  const t = title.trim(), b = body.trim();
  if (t.length < 1 || t.length > ANNOUNCE_TITLE_MAX) return `Nadpis oznamu má mať 1 až ${ANNOUNCE_TITLE_MAX} znakov.`;
  if (b.length < 1 || b.length > ANNOUNCE_BODY_MAX) return `Oznam má mať 1 až ${ANNOUNCE_BODY_MAX} znakov.`;
  return null;
}

export interface ChatMessage { id: string; author_id: string; body: string; created_at: string }
export interface DirectMessage { id: string; sender_id: string; recipient_id: string; body: string; created_at: string; read_at: string | null }
export interface Announcement { id: string; title: string; body: string; pinned: boolean; created_at: string; author_id: string | null }
export interface ChatPerson { id: string; full_name: string; role: string; unread: number; last_at: string | null }
export interface ChatUnread { dm: number; chat: number; announce: number }

export const NO_UNREAD: ChatUnread = { dm: 0, chat: 0, announce: 0 };

export function parseUnread(v: unknown): ChatUnread {
  const r = (Array.isArray(v) ? v[0] : v) as Partial<Record<keyof ChatUnread, unknown>> | null | undefined;
  const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? Math.floor(x) : 0);
  return { dm: n(r?.dm), chat: n(r?.chat), announce: n(r?.announce) };
}

/** Nové správy pripojené ku starým: bez duplicít podľa id, od najstaršej po najnovšiu. */
export function mergeMessages<T extends { id: string; created_at: string }>(old: readonly T[], fresh: readonly T[]): T[] {
  const byId = new Map<string, T>();
  for (const m of old) byId.set(m.id, m);
  for (const m of fresh) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
}

/** Odstráni z lokálneho zoznamu správy, ktoré už server nevracia (zmazané), ak patria do okna, ktoré server poslal. */
export function dropMissing<T extends { id: string; created_at: string }>(local: readonly T[], windowFrom: string, serverIds: ReadonlySet<string>): T[] {
  return local.filter((m) => m.created_at < windowFrom || serverIds.has(m.id));
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';
export { initials as personInitials };
