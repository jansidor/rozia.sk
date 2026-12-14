import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('@/lib/crm/session', () => ({ requireStaff: async () => ({ supa: { rpc }, me: {} }) }));
import { POST } from '../app/crm/(app)/nabory/[id]/pracovny-list/ulozit/route';

const ID = '1e4c2be7-0b2a-4d5f-9e6f-dfe1fb978e31';
const call = (fields: Record<string, string>, origin: string | null = 'https://rozia.najbyvanie.sk', extra: Record<string, string> = {}) => {
  const body = new URLSearchParams(fields);
  const headers: Record<string, string> = { 'content-type': 'application/x-www-form-urlencoded' };
  if (origin) headers.origin = origin;
  Object.assign(headers, extra);
  return POST(new Request(`https://rozia.najbyvanie.sk/crm/nabory/${ID}/pracovny-list/ulozit/`, { method: 'POST', body, headers }), { params: Promise.resolve({ id: ID }) });
};

describe('uloženie pracovného listu (POST route)', () => {
  beforeEach(() => rpc.mockReset());
  it('uloží a vráti na list s potvrdením', async () => {
    rpc.mockResolvedValue({ error: null });
    const r = await call({ kind: 'byty', mesto: 'Ružomberok', izby: '3', po: 'ostat' });
    expect(rpc).toHaveBeenCalledWith('save_worksheet', { p_mandate: ID, p_kind: 'byty', p_data: { mesto: 'Ružomberok', izby: '3' } });
    expect(r.status).toBe(303);
    expect(r.headers.get('location')).toContain('ok=');
    expect(r.headers.get('location')).toContain('/pracovny-list/');
  });
  it('„Uložiť a späť“ presmeruje na detail náboru', async () => {
    rpc.mockResolvedValue({ error: null });
    const r = await call({ kind: 'byty', mesto: 'X', po: 'detail' });
    expect(r.headers.get('location')).toMatch(new RegExp(`^/crm/nabory/${ID}/\\?ok=`));
  });
  it('chyba databázy sa ukáže ako hlásenie', async () => {
    rpc.mockResolvedValue({ error: { message: 'Nábor nie je aktívny' } });
    const r = await call({ kind: 'byty', mesto: 'X' });
    expect(r.headers.get('location')).toContain('chyba=');
  });
  it('zlé číslo neuloží nič', async () => {
    const r = await call({ kind: 'byty', izby: 'abc' });
    expect(rpc).not.toHaveBeenCalled();
    expect(r.headers.get('location')).toContain('chyba=');
  });
  it('Safari posiela Origin: null – nevyhodí chybu a uloží (Sec-Fetch-Site / Referer)', async () => {
    rpc.mockResolvedValue({ error: null });
    const a = await call({ kind: 'byty', mesto: 'X', po: 'detail' }, 'null', { 'sec-fetch-site': 'same-origin' });
    expect(a.headers.get('location')).toContain('ok=');
    const b = await call({ kind: 'byty', mesto: 'X' }, 'null', { referer: 'https://rozia.najbyvanie.sk/crm/nabory/x/pracovny-list/' });
    expect(b.headers.get('location')).toContain('ok=');
    const c = await call({ kind: 'byty', mesto: 'X' }, 'null', { 'sec-fetch-site': 'cross-site' });
    expect(c.headers.get('location')).toContain('chyba=');
  });
  it('cudzí pôvod požiadavky sa odmietne', async () => {
    const r = await call({ kind: 'byty', mesto: 'X' }, 'https://evil.example');
    expect(rpc).not.toHaveBeenCalled();
    expect(r.headers.get('location')).toContain('chyba=');
  });
});
