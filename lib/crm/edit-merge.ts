/**
 * Trojcestné zlúčenie úprav jedného záznamu z dvoch okien (rovnaké pravidlo ako pri klientovi, lib/crm/client-merge.ts):
 * formulár si pamätá, čo načítal (orig). Kľúč, ktorý maklér nezmenil, sa vezme z aktuálneho záznamu; kľúč zmenený na oboch
 * miestach na rôzne hodnoty je konflikt. Chýbajúci kľúč znamená „nevyplnené“.
 */
export type EditRecord = Record<string, string | string[] | number | null | undefined>;

const canon = (v: EditRecord[string]): string => (v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0) ? '' : JSON.stringify(Array.isArray(v) ? [...v].sort() : typeof v === 'string' ? v.trim() : v));

export function mergeRecord<T extends EditRecord>(orig: T, current: T, submitted: T): { values: T; conflicts: string[] } {
  const values: EditRecord = {};
  const conflicts: string[] = [];
  const keys = new Set([...Object.keys(orig), ...Object.keys(current), ...Object.keys(submitted)]);
  for (const k of keys) {
    const o = canon(orig[k]); const c = canon(current[k]); const s = canon(submitted[k]);
    const pick = s === o ? current[k] : c === o || c === s ? submitted[k] : undefined;
    if (s !== o && c !== o && c !== s) { conflicts.push(k); continue; }
    if (canon(pick) !== '') values[k] = pick;
  }
  return { values: values as T, conflicts };
}
