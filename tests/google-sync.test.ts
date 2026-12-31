import { afterEach, describe, expect, it, vi } from 'vitest';
import { randomBytes } from 'node:crypto';

vi.mock('server-only', () => ({}));

import { syncStaff } from '../lib/crm/google-sync';
import { sealSecret } from '../lib/crm/secret-box';

const STAFF = '11111111-1111-1111-1111-111111111111';
const KEY = `k1:${randomBytes(32).toString('base64')}`;

/** Dotaz, na ktorý sa dá reťaziť čokoľvek a ktorý sa nakoniec vyrieši na pripravený výsledok. */
function chain(result: unknown): unknown {
  const p: unknown = new Proxy(function () {}, {
    get: (_t, k) => (k === 'then' ? (res: (v: unknown) => unknown) => Promise.resolve(result).then(res) : k === 'maybeSingle' ? () => Promise.resolve(result) : () => p),
    apply: () => p,
  });
  return p;
}

function fakeDb(upsertError: unknown) {
  const link = { data: { enc_token: sealSecret('refresh', STAFF, { ROZIA_FILE_KEY: KEY }), calendar_id: 'primary' }, error: null };
  const tasks = { data: [{ id: 'task-1', title: 'Zavolať', note: null, due_date: '2026-12-31', due_time: null, done_at: null }], error: null };
  const empty = { data: [], error: null };
  const upserts: unknown[] = [];
  return {
    upserts,
    db: {
      from: (t: string) => (t === 'google_calendar_links' ? chain(link) : t === 'crm_tasks' ? chain(tasks) : t === 'google_calendar_events' ? { select: () => chain(empty), upsert: (v: unknown) => { upserts.push(v); return Promise.resolve({ error: upsertError }); }, delete: () => chain(empty) } : chain(empty)),
      rpc: () => Promise.resolve({ data: [], error: null }),
    },
  };
}

function google() {
  const calls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { method?: string }) => {
    calls.push(`${init?.method ?? 'GET'} ${String(url).includes('oauth2') ? 'token' : 'events'}`);
    if (String(url).includes('oauth2')) return new Response(JSON.stringify({ access_token: 'at' }), { status: 200 });
    if (init?.method === 'POST') return new Response(JSON.stringify({ id: 'g-1' }), { status: 200 });
    return new Response('{}', { status: 204 });
  }));
  return calls;
}

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('syncStaff: prepojenie udalosti s Google', () => {
  const env = () => { vi.stubEnv('GOOGLE_CLIENT_ID', 'id'); vi.stubEnv('GOOGLE_CLIENT_SECRET', 'secret'); vi.stubEnv('ROZIA_FILE_KEY', KEY); };

  it('keď sa prepojenie nezapíše, nová udalosť v Google sa zmaže (inak by vznikla duplicita)', async () => {
    env();
    const calls = google();
    const { db } = fakeDb({ message: 'db down' });
    const r = await syncStaff(db as never, STAFF);
    expect(calls).toContain('POST events');
    expect(calls).toContain('DELETE events');
    expect(r.created).toBe(0);
    expect(r.error).not.toBeNull();
  });

  it('keď zápis vyjde, udalosť ostane', async () => {
    env();
    const calls = google();
    const { db, upserts } = fakeDb(null);
    const r = await syncStaff(db as never, STAFF);
    expect(calls).not.toContain('DELETE events');
    expect(upserts).toHaveLength(1);
    expect(r).toMatchObject({ created: 1, error: null });
  });
});
