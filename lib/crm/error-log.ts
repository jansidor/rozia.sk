/**
 * Automatický záznam pádov (0080). Do databázy ide len zovšeobecnená cesta (bez id a parametrov) a krátky očistený text chyby;
 * nikdy obsah formulárov, údaje klientov ani adresa s parametrami.
 */

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const EMAIL = /[^\s@"'<>]+@[^\s@"'<>]+/g;
const URL_RE = /https?:\/\/[^\s"'<>)]+/gi;
const LONG_NUMBER = /\d{4,}/g;
const TOKEN = /\b[A-Za-z0-9_-]{32,}\b/g;

/** Cesta bez parametrov a bez konkrétnych id: uuid a čísla v segmente sa nahradia „[id]“. Neplatná vstupná hodnota dá „/“. */
export function normalizeRoute(v: unknown): string {
  if (typeof v !== 'string') return '/';
  const path = (v.split(/[?#]/)[0] ?? '').trim();
  if (!path.startsWith('/')) return '/';
  const out = path
    .split('/')
    .map((seg) => (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(seg) || /^\d+$/.test(seg) ? '[id]' : seg))
    .join('/')
    .replace(/\/(page|route)$/, '') || '/';
  return /^\/[A-Za-z0-9/_[\]().-]*$/.test(out) && out.length <= 200 ? out : '/';
}

/** Text chyby bez e-mailov, odkazov, uuid, dlhých čísiel a tokenov; najviac 300 znakov, jeden riadok. */
export function scrubMessage(v: unknown): string {
  const raw = v instanceof Error ? v.message : typeof v === 'string' ? v : '';
  return raw
    .replace(URL_RE, '[odkaz]')
    .replace(EMAIL, '[e-mail]')
    .replace(UUID, '[id]')
    .replace(TOKEN, '[token]')
    .replace(LONG_NUMBER, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300) || 'Neznáma chyba';
}

export function cleanDigest(v: unknown): string | null {
  return typeof v === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(v) ? v : null;
}
