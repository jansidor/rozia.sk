/** Nábory so zástupným majiteľom „Majiteľ neurčený (import)“ (0082): zoskupenie a ponuka majiteľa z LV. */

export interface UnownedMandate {
  id: string;
  title: string;
  address: string | null;
  status: string;
  broker_id: string;
  case_no: number | null;
}

/** Aktívne nábory sa dopĺňajú hneď; archivované a predané len počítame. */
export function splitUnowned<T extends { status: string }>(rows: T[]): { active: T[]; other: T[] } {
  const active = rows.filter((r) => r.status === 'aktivny');
  return { active, other: rows.filter((r) => r.status !== 'aktivny') };
}

/** Počet aktívnych náborov bez majiteľa podľa makléra (pre admina), od najväčšieho. */
export function countByBroker(rows: { status: string; broker_id: string }[]): { broker_id: string; count: number }[] {
  const m = new Map<string, number>();
  for (const r of rows) if (r.status === 'aktivny') m.set(r.broker_id, (m.get(r.broker_id) ?? 0) + 1);
  return [...m].map(([broker_id, count]) => ({ broker_id, count })).sort((a, b) => b.count - a.count);
}

/** Meno bez diakritiky, veľkých písmen a poradia slov: „Novák Ján“ = „jan novak“. */
export function nameKey(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean).sort().join(' ');
}

/**
 * Vlastníci z LV, ktorých vieme spárovať s existujúcim klientom makléra (len ponuka, potvrdzuje maklér),
 * a ostatní, ktorých možno založiť ako nových klientov.
 */
export function suggestOwners(lvNames: string[], clients: { id: string; full_name: string }[]): { match: { id: string; full_name: string }[]; unmatched: string[] } {
  const byKey = new Map<string, { id: string; full_name: string }>();
  for (const c of clients) byKey.set(nameKey(c.full_name), c);
  const match: { id: string; full_name: string }[] = [];
  const unmatched: string[] = [];
  for (const n of lvNames) {
    const hit = byKey.get(nameKey(n));
    if (hit) { if (!match.some((x) => x.id === hit.id)) match.push(hit); } else if (n.trim()) unmatched.push(n.trim());
  }
  return { match, unmatched };
}
