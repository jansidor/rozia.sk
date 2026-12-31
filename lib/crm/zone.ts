/**
 * Dni, mesiace, štvrťroky a roky v časovej zóne Bratislavy. Server beží v UTC, takže bez prepočtu by obchod uzavretý
 * 1. 1. o 00:30 miestneho času patril ešte do starého roka, mesiaca a štvrťroka.
 */
const ZONE = 'Europe/Bratislava';
const parts = new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });

/** Rok, mesiac (0–11) a deň okamihu podľa času v Bratislave. */
export function zonedYmd(at: Date): { y: number; m: number; d: number } {
  const get = (t: string) => Number(parts.formatToParts(at).find((p) => p.type === t)!.value);
  return { y: get('year'), m: get('month') - 1, d: get('day') };
}

/** O koľko ms je čas v Bratislave pred UTC v danom okamihu (1 alebo 2 hodiny). */
function offsetMs(at: Date): number {
  const get = (t: string) => Number(parts.formatToParts(at).find((p) => p.type === t)!.value);
  return Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second')) - Math.floor(at.getTime() / 1000) * 1000;
}

/** Okamih polnoci (00:00 v Bratislave) daného dňa. Mesiac a deň mimo rozsahu sa prenesú ako v Date.UTC (m = 12 je január ďalšieho roka). */
export function zonedMidnight(y: number, m: number, d: number): Date {
  const utc = Date.UTC(y, m, d);
  const guess = utc - offsetMs(new Date(utc));
  return new Date(utc - offsetMs(new Date(guess)));
}
