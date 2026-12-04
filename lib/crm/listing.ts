/** Filtre zoznamu Nehnuteľnosti (nábory) z URL: ?stav=, ?q=, ?moje=1. Všetko je len pohodlie, prístup vynucuje RLS. */
export const STATUS_TABS = [
  { value: 'vsetky', label: 'Všetky' },
  { value: 'aktivny', label: 'Aktívne' },
  { value: 'predany', label: 'Predané' },
  { value: 'nedohodnuty', label: 'Nedohodnuté' },
  { value: 'archiv', label: 'Archív' },
] as const;

export type StatusTab = (typeof STATUS_TABS)[number]['value'];

export interface MandateFilters { stav: StatusTab; q: string; mine: boolean }

/**
 * Hľadaný text pre PostgREST `or(... ilike ...)`: ponechá písmená (aj s diakritikou), číslice, medzeru, lomku, bodku a pomlčku.
 * Čiarky, zátvorky, hviezdičky a úvodzovky by rozbili filter, preto sa odstránia. Najviac 60 znakov.
 */
export function cleanSearch(raw: string | undefined): string {
  return (raw ?? '').normalize('NFC').replace(/[^\p{L}\p{N} /.\-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
}

export function parseFilters(sp: { stav?: string; q?: string; moje?: string }): MandateFilters {
  const stav = (STATUS_TABS.find((t) => t.value === sp.stav)?.value ?? 'vsetky') as StatusTab;
  return { stav, q: cleanSearch(sp.q), mine: sp.moje === '1' };
}

/** Odkaz na zoznam so zmeneným filtrom; predvolené hodnoty sa do URL nepíšu. */
export function filterHref(f: MandateFilters, patch: Partial<MandateFilters>): string {
  const n = { ...f, ...patch };
  const p = new URLSearchParams();
  if (n.stav !== 'vsetky') p.set('stav', n.stav);
  if (n.q) p.set('q', n.q);
  if (n.mine) p.set('moje', '1');
  const qs = p.toString();
  return `/crm/nabory/${qs ? `?${qs}` : ''}`;
}

/** Spočíta nábory podľa stavu pre počty na prepínačoch. */
export function countByStatus(rows: { status: string }[]): Record<StatusTab, number> {
  const out = { vsetky: rows.length, aktivny: 0, predany: 0, nedohodnuty: 0, archiv: 0 } as Record<StatusTab, number>;
  for (const r of rows) if (r.status in out && r.status !== 'vsetky') out[r.status as StatusTab] += 1;
  return out;
}
