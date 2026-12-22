/** Filtre zoznamu Nehnuteľnosti (nábory) z URL: ?stav=, ?q=, ?moje=1. Všetko je len pohodlie, prístup vynucuje RLS. */
export const STATUS_TABS = [
  { value: 'vsetky', label: 'Všetky' },
  { value: 'aktivny', label: 'Aktívne' },
  { value: 'predany', label: 'Predané' },
  { value: 'nedohodnuty', label: 'Nedohodnuté' },
  { value: 'archiv', label: 'Archív' },
] as const;

export type StatusTab = (typeof STATUS_TABS)[number]['value'];

export const MANDATE_PAGE_SIZES = [10, 25, 50, 100] as const;

export interface MandateFilters { stav: StatusTab; q: string; mine: boolean; makler: string; pobocka: string; n: number; p: number }

/**
 * Hľadaný text pre PostgREST `or(... ilike ...)`: ponechá písmená (aj s diakritikou), číslice, medzeru, lomku, bodku a pomlčku.
 * Čiarky, zátvorky, hviezdičky a úvodzovky by rozbili filter, preto sa odstránia. Najviac 60 znakov.
 */
export function cleanSearch(raw: string | undefined): string {
  return (raw ?? '').normalize('NFC').replace(/[^\p{L}\p{N} /.\-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseFilters(sp: { stav?: string; q?: string; moje?: string; makler?: string; pobocka?: string; n?: string; p?: string }): MandateFilters {
  const stav = (STATUS_TABS.find((t) => t.value === sp.stav)?.value ?? 'vsetky') as StatusTab;
  const n = Number(sp.n);
  const p = Number(sp.p);
  return {
    stav, q: cleanSearch(sp.q), mine: sp.moje === '1',
    makler: sp.makler && UUID.test(sp.makler) ? sp.makler : '', pobocka: sp.pobocka && UUID.test(sp.pobocka) ? sp.pobocka : '',
    n: (MANDATE_PAGE_SIZES as readonly number[]).includes(n) ? n : 10, p: Number.isInteger(p) && p >= 1 && p <= 10_000 ? p : 1,
  };
}

/** Odkaz na zoznam so zmeneným filtrom; predvolené hodnoty sa do URL nepíšu. */
export function filterHref(f: MandateFilters, patch: Partial<MandateFilters>, base = '/crm/nabory/'): string {
  const n = { ...f, ...patch };
  const p = new URLSearchParams();
  if (n.stav !== 'vsetky') p.set('stav', n.stav);
  if (n.makler) p.set('makler', n.makler);
  if (n.pobocka) p.set('pobocka', n.pobocka);
  if (n.q) p.set('q', n.q);
  if (n.mine) p.set('moje', '1');
  if (n.n !== 10) p.set('n', String(n.n));
  if (n.p !== 1) p.set('p', String(n.p));
  const qs = p.toString();
  return `${base}${qs ? `?${qs}` : ''}`;
}

/** Spočíta nábory podľa stavu pre počty na prepínačoch. */
export function countByStatus(rows: { status: string }[]): Record<StatusTab, number> {
  const out = { vsetky: rows.length, aktivny: 0, predany: 0, nedohodnuty: 0, archiv: 0 } as Record<StatusTab, number>;
  for (const r of rows) if (r.status in out && r.status !== 'vsetky') out[r.status as StatusTab] += 1;
  return out;
}
