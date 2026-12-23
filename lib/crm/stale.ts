/** Klienti makléra, ku ktorým dlho nebola žiadna aktivita (poznámka, úloha). Čisté funkcie na „Dnes na rade“; nič sa neukladá. */

export const STALE_DAYS = 21;

export interface StaleClient { id: string; full_name: string; created_at: string }
export interface StaleTouch { client_id: string | null; at: string }

const DAY = 86_400_000;

/** Počet celých dní medzi dvoma ISO dátumami (YYYY-MM-DD alebo ISO čas); záporné nie. */
export function daysBetween(fromIso: string, toDate: string): number {
  const a = Date.parse(fromIso.slice(0, 10) + 'T00:00:00Z');
  const b = Date.parse(toDate + 'T00:00:00Z');
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.max(0, Math.floor((b - a) / DAY));
}

export interface StaleRow { id: string; full_name: string; days: number }

/**
 * Klient je „bez kontaktu“, ak od jeho poslednej aktivity (vznik, poznámka, úloha) prešlo aspoň `limit` dní
 * a nemá otvorenú úlohu (tá ho už pripomína sama). Najdlhšie bez kontaktu je prvý.
 */
export function staleClients(
  clients: StaleClient[], touches: StaleTouch[], openTaskClientIds: ReadonlySet<string>, today: string, limit = STALE_DAYS,
): StaleRow[] {
  const last = new Map<string, string>();
  for (const c of clients) last.set(c.id, c.created_at);
  for (const t of touches) {
    if (!t.client_id || !last.has(t.client_id)) continue;
    if (t.at > last.get(t.client_id)!) last.set(t.client_id, t.at);
  }
  return clients
    .filter((c) => !openTaskClientIds.has(c.id))
    .map((c) => ({ id: c.id, full_name: c.full_name, days: daysBetween(last.get(c.id)!, today) }))
    .filter((r) => r.days >= limit)
    .sort((a, b) => b.days - a.days);
}

export const staleLabel = (days: number): string => `${days} dní bez kontaktu`;
