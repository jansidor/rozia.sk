/** Dopyty z kalkulačky nacenime.sk, ktoré sa nepodarilo spracovať: upozornenie pre admina (bez opakovania a bez migrácie). */

export interface InboundProblem {
  id: string;
  event_id: string;
  status: string;
  error: string | null;
  received_at: string;
  payload: Record<string, unknown> | null;
}

export interface InboundProblemView {
  id: string;
  reason: string;
  receivedAt: string;
  contact: string;
}

/** Udalosť, ktorá visí v stave „received“ dlhšie ako toto (ms), sa považuje za zaseknutú. */
export const STUCK_AFTER_MS = 15 * 60 * 1000;

/** Chybná udalosť, alebo prijatá a dlho nespracovaná. */
export function isProblem(e: Pick<InboundProblem, 'status' | 'received_at'>, now: number): boolean {
  if (e.status === 'error') return true;
  return e.status === 'received' && now - Date.parse(e.received_at) > STUCK_AFTER_MS;
}

function text(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

/** Dôvod, meno a kontakt z uloženej udalosti, aby sa dopyt dal vybaviť ručne. */
export function describeProblem(e: InboundProblem): InboundProblemView {
  const p = e.payload ?? {};
  const contact = [text(p.meno), text(p.telefon), text(p.email)].filter(Boolean).join(', ');
  const reason = e.status === 'received' ? 'Prijatý, ale nespracovaný' : text(e.error) || 'Neznáma chyba';
  return { id: e.id, reason, receivedAt: e.received_at, contact: contact || 'bez kontaktu' };
}

/** Počet podľa dôvodu, od najčastejšieho. */
export function countByReason(rows: InboundProblemView[]): { reason: string; count: number }[] {
  const m = new Map<string, number>();
  for (const r of rows) m.set(r.reason, (m.get(r.reason) ?? 0) + 1);
  return [...m].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count);
}
