/**
 * Záznam z obhliadky: z prepisu (alebo vloženého textu) sa urobí krátke zhrnutie a návrh ďalšieho kroku.
 * Výsledok je len návrh: maklér ho upraví a uloží ako poznámku k náboru a voliteľne ako úlohu. Čisté funkcie, volanie Claude je vo visit-api.ts.
 */
import { redactPersonalNumbers } from './voice';

export const VISIT_SYSTEM = [
  'Spracúvaš záznam makléra z obhliadky nehnuteľnosti v slovenčine.',
  'Urob vecné zhrnutie (3 až 6 viet): kto bol na obhliadke (len rolu, nie mená), čo sa páčilo, čo vadilo, otázky, námietky a ďalšie dohodnuté kroky.',
  'Používaj len to, čo je v zázname. Nič si nevymýšľaj. Nepíš telefónne čísla, e-maily, rodné čísla ani čísla dokladov.',
  'Navrhni jeden konkrétny ďalší krok makléra a o koľko dní ho treba urobiť, ak to zo záznamu vyplýva (inak 0).',
  'Napíš aj krátku správu klientovi po obhliadke (2 až 4 vety, slušne, po slovensky, vykaj): poďakuj za obhliadku, pripomeň len to, čo v zázname naozaj odznelo, a navrhni ďalší krok. Bez mena, kontaktov a sľubov, ktoré v zázname nie sú. Správu odošle maklér sám po kontrole.',
  'Odpovedz výhradne volaním nástroja visit_note.',
].join('\n');

export const VISIT_TOOL = {
  name: 'visit_note',
  description: 'Zhrnutie obhliadky a návrh ďalšieho kroku.',
  input_schema: {
    type: 'object',
    properties: {
      summary: { type: 'string', description: 'Zhrnutie obhliadky, 3 až 6 viet.' },
      next_step: { type: 'string', description: 'Jeden konkrétny ďalší krok makléra, alebo prázdny text.' },
      next_days: { type: 'integer', description: 'Za koľko dní urobiť ďalší krok (0 = bez termínu).' },
      client_message: { type: 'string', description: 'Krátka správa klientovi po obhliadke, 2 až 4 vety, vykanie, bez mena a kontaktov.' },
    },
    required: ['summary', 'next_step', 'next_days', 'client_message'],
  },
} as const;

/** Dnešný dátum a deň v týždni (Europe/Bratislava), aby model vedel prepočítať „vo štvrtok“ či „v piatok“ na počet dní. */
export function todayLine(now: Date = new Date()): string {
  const tz = { timeZone: 'Europe/Bratislava' } as const;
  const weekday = new Intl.DateTimeFormat('sk-SK', { ...tz, weekday: 'long' }).format(now);
  const iso = new Intl.DateTimeFormat('en-CA', { ...tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  return `Dnes je ${weekday} ${iso}. Ak záznam spomína deň v týždni alebo dátum, vypočítaj next_days presne od dnešného dňa (napr. „vo štvrtok“ je najbližší budúci štvrtok).`;
}

export const visitPrompt = (transcript: string, now: Date = new Date()): string => `${todayLine(now)}\n<zaznam>\n${transcript}\n</zaznam>`;

export interface VisitDraft { summary: string; next_step: string; next_days: string; client_message: string }

const clean = (v: unknown, max: number): string => {
  const s = (typeof v === 'string' ? v : '')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f<>]/g, ' ')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '')
    .replace(/(?:\+|00)\d[\d\s/-]{7,}\d/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim();
  return redactPersonalNumbers(s).slice(0, max);
};

/** Odpoveď modelu → bezpečný návrh. Počet dní len 0 až 60 (0 = bez termínu). */
export function sanitizeVisit(input: unknown): VisitDraft {
  const o = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  const days = Number(o.next_days);
  const d = Number.isInteger(days) && days >= 0 && days <= 60 ? days : 0;
  return { summary: clean(o.summary, 1500), next_step: clean(o.next_step, 200).replace(/\n/g, ' '), next_days: String(d), client_message: clean(o.client_message, 600) };
}

/** Dátum RRRR-MM-DD o `days` dní od `today` (RRRR-MM-DD), prázdny pri 0. */
export function dueFromDays(today: string, days: string): string {
  const n = Number(days);
  if (!Number.isInteger(n) || n <= 0) return '';
  const d = new Date(`${today}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Názov úlohy, ktorá maklérovi pripomenie poslať správu klientovi po obhliadke. */
export const FOLLOW_UP_TITLE = 'Poslať klientovi správu po obhliadke';
export const FOLLOW_UP_MAX = 600;
