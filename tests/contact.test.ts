import { beforeEach, describe, expect, it, vi } from 'vitest';

const insert = vi.fn(async (_row: Record<string, unknown>) => ({ error: null as null | { message: string } }));
vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ referer: 'https://rozia.sk/kariera/', 'user-agent': 'test' }) }));
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ from: (t: string) => ({ insert: (row: Record<string, unknown>) => insert({ ...row, _table: t }) }) }) }));

const { submitContact } = await import('../app/actions');
const { GDPR_TEXT_CONTACT } = await import('../lib/schemas');

function form(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}
const valid = { kind: 'kariera', context: '', name: 'Ján Maklér', phone: '0905 123 456', email: '', message: '5 rokov, Liptov', gdpr: 'on' };

describe('formulár „Dohodnite si 20-minútový rozhovor“ (submitContact, kind=kariera)', () => {
  beforeEach(() => {
    insert.mockClear();
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://x.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'test';
  });

  it('platný formulár sa uloží do leads so súhlasom a kontextom', async () => {
    expect(await submitContact({ status: 'idle' }, form(valid))).toEqual({ status: 'ok' });
    expect(insert).toHaveBeenCalledOnce();
    const row = insert.mock.calls[0]![0];
    expect(row).toMatchObject({
      _table: 'leads', kind: 'kariera', name: 'Ján Maklér', email: null, message: '5 rokov, Liptov',
      gdpr_consent: true, gdpr_consent_text: GDPR_TEXT_CONTACT, marketing_consent: false,
      source_path: 'https://rozia.sk/kariera/',
    });
    expect(row.phone).toMatch(/^\+421/);
  });

  it('bez súhlasu, mena, telefónu či správy sa nič neuloží', async () => {
    const res = await submitContact({ status: 'idle' }, form({ ...valid, gdpr: '', name: '', phone: '12', message: '' }));
    expect(res.status).toBe('error');
    if (res.status === 'error') expect(Object.keys(res.errors).sort()).toEqual(['gdpr', 'message', 'name', 'phone']);
    expect(insert).not.toHaveBeenCalled();
  });

  it('robot, ktorý vyplní skryté pole, dostane „ok“, ale nič sa neuloží', async () => {
    expect(await submitContact({ status: 'idle' }, form({ ...valid, web: 'http://spam.example' }))).toEqual({ status: 'ok' });
    expect(insert).not.toHaveBeenCalled();
  });

  it('chyba databázy ukáže náhradný kontakt', async () => {
    insert.mockResolvedValueOnce({ error: { message: 'boom' } });
    const res = await submitContact({ status: 'idle' }, form(valid));
    expect(res).toMatchObject({ status: 'error', message: expect.stringContaining('info@rozia.sk') });
  });
});
