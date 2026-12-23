/** Rebríček maklérov na Prehľade (broker_ranking, 0067). Čisté funkcie, aby sa dali testovať. */
export const RANKING_DAYS = 90;
export const RANKING_TABS = [
  { key: 'nabrate', label: 'Nabraté' },
  { key: 'predane', label: 'Predané' },
  { key: 'netto', label: 'Netto' },
  { key: 'brutto', label: 'Brutto' },
  { key: 'ocakavane', label: 'Očakávané provízie' },
] as const;
export type RankingKey = (typeof RANKING_TABS)[number]['key'];

export interface RankingRow {
  pos: number; staff_id: string; full_name: string; photo_path: string | null;
  acquired: number; sold: number; net: number | string; gross: number | string; expected: number | string; ratio: number | string; collabs: number;
}

export function parseRankingKey(v: unknown): RankingKey {
  return RANKING_TABS.some((t) => t.key === v) ? (v as RankingKey) : 'nabrate';
}

/** Ratio 0 až 1 ako percento („0%“, „33%“). */
export const ratioText = (r: number | string): string => `${Math.round(Number(r) * 100)}%`;

/** Iniciály do kruhu, keď maklér nemá fotku. */
export const initials = (name: string): string => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('');
