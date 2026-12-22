/** Ako dlho čaká nepridelený dopyt: text a závažnosť pre značku v zoznamoch (Na pridelenie, Nepridelené). Čistá funkcia. */
export type WaitLevel = 'ok' | 'warn' | 'late';
export interface WaitInfo { label: string; level: WaitLevel }

/** Po tejto dobe sa čakanie označí žlto, po druhej červeno (v minútach). */
export const WARN_MINUTES = 30;
export const LATE_MINUTES = 240;

export function waitInfo(since: string | null | undefined, now: Date): WaitInfo | null {
  if (!since) return null;
  const t = Date.parse(since);
  if (Number.isNaN(t)) return null;
  const min = Math.max(0, Math.floor((now.getTime() - t) / 60_000));
  const level: WaitLevel = min >= LATE_MINUTES ? 'late' : min >= WARN_MINUTES ? 'warn' : 'ok';
  if (min < 1) return { label: 'práve prišlo', level };
  if (min < 60) return { label: `čaká ${min} min`, level };
  const h = Math.floor(min / 60);
  if (h < 24) return { label: `čaká ${h} h`, level };
  const d = Math.floor(h / 24);
  return { label: `čaká ${d} ${d === 1 ? 'deň' : d < 5 ? 'dni' : 'dní'}`, level };
}
