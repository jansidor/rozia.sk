/**
 * Zápis termínov z Rozie do Google kalendára makléra (migrácia 0070). Jednosmerne: Rozia → Google, nič sa nečíta späť.
 * Čisté funkcie a volania Google REST API cez `fetch` (bez balíka googleapis). Do udalosti ide len názov a dátum/čas, nikdy poznámka.
 * Funkcia je skrytá, kým vo Verceli nie sú GOOGLE_CLIENT_ID a GOOGLE_CLIENT_SECRET (a ROZIA_FILE_KEY na šifrovanie tokenu).
 */
import { createHash } from 'node:crypto';
import type { CalDeadline, CalTask } from './calendar';

/** Udalosť z crm_events (0077) v tvare pre zápis do Google: len názov a dátum/čas, nikdy poznámka. */
export interface SyncEvent { id: string; title: string; start_date: string; end_date: string; start_time: string | null; end_time: string | null }

export const GOOGLE_SCOPE = 'https://www.googleapis.com/auth/calendar.events';
export const GOOGLE_CALLBACK_PATH = '/api/google/callback';
const TZ = 'Europe/Bratislava';

type Env = Record<string, string | undefined>;
export const googleConfigured = (env: Env = process.env): boolean => Boolean(env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim());
export const googleRedirectUri = (siteUrl: string): string => `${siteUrl.replace(/\/$/, '')}${GOOGLE_CALLBACK_PATH}`;

export function googleAuthUrl(clientId: string, redirectUri: string, state: string): string {
  const p = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: GOOGLE_SCOPE, access_type: 'offline', prompt: 'consent', include_granted_scopes: 'false', state });
  return `https://accounts.google.com/o/oauth2/v2/auth?${p.toString()}`;
}

export type SourceKind = 'task' | 'deadline' | 'event';
export interface GoogleEventBody {
  summary: string;
  start: { date: string } | { dateTime: string; timeZone: string };
  end: { date: string } | { dateTime: string; timeZone: string };
  extendedProperties: { private: { rozia: string } };
}
export interface DesiredEvent { kind: SourceKind; id: string; hash: string; body: GoogleEventBody }

const nextDay = (date: string): string => { const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };

/** Čas HH:MM + 1 hodina, najviac 23:59 (udalosť nepresahuje polnoc). */
export function plusHour(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  return (h as number) >= 23 ? '23:59' : `${String((h as number) + 1).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function eventBody(title: string, date: string, time: string | null): GoogleEventBody {
  const base = { summary: title.slice(0, 200), extendedProperties: { private: { rozia: '1' } } };
  if (!time) return { ...base, start: { date }, end: { date: nextDay(date) } };
  const t = time.slice(0, 5);
  return { ...base, start: { dateTime: `${date}T${t}:00`, timeZone: TZ }, end: { dateTime: `${date}T${plusHour(t)}:00`, timeZone: TZ } };
}

/** Viacdňová udalosť: celodenná končí nasledujúci deň po poslednom dni; s časom končí v `end_time` (alebo o hodinu neskôr) posledný deň. */
export function spanBody(e: SyncEvent): GoogleEventBody {
  const base = { summary: e.title.slice(0, 200), extendedProperties: { private: { rozia: '1' } } };
  if (!e.start_time) return { ...base, start: { date: e.start_date }, end: { date: nextDay(e.end_date) } };
  const st = e.start_time.slice(0, 5);
  const en = e.end_time ? e.end_time.slice(0, 5) : e.end_date === e.start_date ? plusHour(st) : st;
  return { ...base, start: { dateTime: `${e.start_date}T${st}:00`, timeZone: TZ }, end: { dateTime: `${e.end_date}T${en}:00`, timeZone: TZ } };
}

const hashOf = (b: GoogleEventBody): string => createHash('sha256').update(JSON.stringify(b)).digest('hex').slice(0, 32);

/** Čo má byť v Google kalendári: nesplnené úlohy s termínom, termíny aktívnych náborov a vlastné udalosti makléra. */
export function desiredEvents(tasks: CalTask[], deadlines: CalDeadline[], events: SyncEvent[] = []): Map<string, DesiredEvent> {
  const out = new Map<string, DesiredEvent>();
  for (const t of tasks) {
    if (!t.due_date || t.done_at) continue;
    const body = eventBody(t.title, t.due_date, t.due_time ?? null);
    out.set(`task:${t.id}`, { kind: 'task', id: t.id, hash: hashOf(body), body });
  }
  for (const d of deadlines) {
    const body = eventBody(d.title, d.due_date, null);
    out.set(`deadline:${d.id}`, { kind: 'deadline', id: d.id, hash: hashOf(body), body });
  }
  for (const e of events) {
    const body = spanBody(e);
    out.set(`event:${e.id}`, { kind: 'event', id: e.id, hash: hashOf(body), body });
  }
  return out;
}

export interface Mapped { kind: SourceKind; id: string; googleId: string; hash: string }
export interface SyncPlan { create: DesiredEvent[]; update: (DesiredEvent & { googleId: string })[]; remove: Mapped[] }

export function planSync(desired: Map<string, DesiredEvent>, mapped: Mapped[]): SyncPlan {
  const have = new Map(mapped.map((m) => [`${m.kind}:${m.id}`, m]));
  const plan: SyncPlan = { create: [], update: [], remove: [] };
  for (const [key, d] of desired) {
    const m = have.get(key);
    if (!m) plan.create.push(d);
    else if (m.hash !== d.hash) plan.update.push({ ...d, googleId: m.googleId });
  }
  for (const [key, m] of have) if (!desired.has(key)) plan.remove.push(m);
  return plan;
}

// ───────── Google REST (fetch) ─────────
export class GoogleError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) { super(message); }
}

type Fetch = typeof fetch;

export async function exchangeCode(code: string, redirectUri: string, env: Env = process.env, f: Fetch = fetch): Promise<{ refreshToken: string }> {
  const res = await f('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: env.GOOGLE_CLIENT_ID ?? '', client_secret: env.GOOGLE_CLIENT_SECRET ?? '', redirect_uri: redirectUri, grant_type: 'authorization_code' }),
  });
  const j = (await res.json().catch(() => ({}))) as { refresh_token?: string; scope?: string; error?: string };
  if (!res.ok || !j.refresh_token) throw new GoogleError('Google nevrátil prístup.', res.status, j.error);
  if (!(j.scope ?? '').split(' ').includes(GOOGLE_SCOPE)) throw new GoogleError('Chýba povolenie na zápis do kalendára.', 400, 'scope');
  return { refreshToken: j.refresh_token };
}

export async function accessToken(refreshToken: string, env: Env = process.env, f: Fetch = fetch): Promise<string> {
  const res = await f('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID ?? '', client_secret: env.GOOGLE_CLIENT_SECRET ?? '', refresh_token: refreshToken, grant_type: 'refresh_token' }),
  });
  const j = (await res.json().catch(() => ({}))) as { access_token?: string; error?: string };
  if (!res.ok || !j.access_token) throw new GoogleError('Prístup ku kalendáru bol zrušený alebo vypršal.', res.status, j.error);
  return j.access_token;
}

export async function revokeToken(token: string, f: Fetch = fetch): Promise<void> {
  try { await f('https://oauth2.googleapis.com/revoke', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token }) }); } catch { /* odpojenie sa nesmie zastaviť na sieti */ }
}

const api = (cal: string, path = '') => `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(cal)}/events${path}`;

async function call(f: Fetch, token: string, method: string, url: string, body?: unknown): Promise<Response> {
  return f(url, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
}

export async function insertEvent(token: string, cal: string, body: GoogleEventBody, f: Fetch = fetch): Promise<string> {
  const res = await call(f, token, 'POST', api(cal), body);
  const j = (await res.json().catch(() => ({}))) as { id?: string };
  if (!res.ok || !j.id) throw new GoogleError('Udalosť sa nepodarilo vytvoriť.', res.status);
  return j.id;
}

/** Vráti false, keď udalosť v Google už neexistuje (maklér ju zmazal), aby sa dala vytvoriť nanovo. */
export async function patchEvent(token: string, cal: string, id: string, body: GoogleEventBody, f: Fetch = fetch): Promise<boolean> {
  const res = await call(f, token, 'PATCH', api(cal, `/${encodeURIComponent(id)}`), body);
  if (res.status === 404 || res.status === 410) return false;
  if (!res.ok) throw new GoogleError('Udalosť sa nepodarilo zmeniť.', res.status);
  return true;
}

export async function deleteEvent(token: string, cal: string, id: string, f: Fetch = fetch): Promise<void> {
  const res = await call(f, token, 'DELETE', api(cal, `/${encodeURIComponent(id)}`));
  if (!res.ok && res.status !== 404 && res.status !== 410) throw new GoogleError('Udalosť sa nepodarilo zmazať.', res.status);
}
