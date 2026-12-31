import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';

vi.mock('server-only', () => ({}));
const { rpc, upload, remove, download, visible } = vi.hoisted(() => ({ rpc: vi.fn(), upload: vi.fn(async () => true), remove: vi.fn(), download: vi.fn(), visible: vi.fn() }));
vi.mock('@/lib/crm/session', () => ({ requireStaff: async () => ({ supa: { rpc, from: () => ({ select: () => ({ eq: () => ({ maybeSingle: visible }) }) }) }, me: { role: 'broker' } }) }));
vi.mock('@/lib/crm/service', () => ({ uploadPrivateFile: upload, removePrivateFile: remove, downloadPrivateFile: download }));
import { POST } from '../app/crm/(app)/dokumentacia/nahrat/route';

const ID = '1e4c2be7-0b2a-4d5f-9e6f-dfe1fb978e31';
const call = (headers: Record<string, string>) => {
  const body = new FormData();
  body.set('mandate', ID);
  body.set('kind', 'lv');
  body.set('back', `/crm/nabory/${ID}/`);
  body.set('file', new File(['%PDF-1.7 vymyslený obsah'], 'list_vlastnictva (5).pdf', { type: 'application/pdf' }));
  return POST(new Request('https://rozia.najbyvanie.sk/crm/dokumentacia/nahrat/', { method: 'POST', body, headers }));
};

describe('nahratie dokumentu k náboru', () => {
  beforeEach(() => { rpc.mockReset().mockResolvedValue({ error: null }); upload.mockClear(); });
  it('formulár z CRM (Origin: null) prejde', async () => {
    const r = await call({ origin: 'null', 'sec-fetch-site': 'same-origin' });
    expect(r.status).toBe(303);
    expect(r.headers.get('location')).toContain('ok=');
    expect(rpc).toHaveBeenCalledWith('register_mandate_file', expect.objectContaining({ p_mandate: ID, p_kind: 'lv', p_mime: 'application/pdf' }));
  });
  it('cudzia stránka sa odmietne', async () => {
    for (const h of [{ origin: 'null', 'sec-fetch-site': 'cross-site' }, { origin: 'https://zly.sk' }, { origin: 'null' }] as Record<string, string>[]) expect((await call(h)).status).toBe(403);
    expect(upload).not.toHaveBeenCalled();
  });
});

describe('súbor už v úložisku (cesta z formulára)', () => {
  const run = () => {
    const body = new FormData();
    body.set('mandate', ID); body.set('kind', 'lv'); body.set('back', `/crm/nabory/${ID}/`);
    body.set('path', `${ID}/0b9c1f7a-3d2e-4c55-8a10-1f2e3d4c5b6a.pdf`);
    return POST(new Request('https://rozia.najbyvanie.sk/crm/dokumentacia/nahrat/', { method: 'POST', body, headers: { origin: 'null', 'sec-fetch-site': 'same-origin' } }));
  };
  beforeEach(() => { remove.mockReset(); download.mockReset(); visible.mockReset(); });
  it('nábor, ktorý používateľ nevidí (RLS): súbor sa nečíta ani nemaže', async () => {
    visible.mockResolvedValue({ data: null });
    const r = await run();
    expect(r.status).toBe(303);
    expect(download).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });
});

it('pôvod požiadavky v CRM kontroluje len isSameOrigin', () => {
  const dir = new URL('../app/crm/', import.meta.url);
  const own = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('route.ts') && readFileSync(new URL(f.split('/').map(encodeURIComponent).join('/'), dir), 'utf8').includes("get('origin')"));
  expect(own).toEqual([]);
});
