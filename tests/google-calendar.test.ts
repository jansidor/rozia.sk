import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { desiredEvents, eventBody, spanBody, googleAuthUrl, googleConfigured, googleRedirectUri, plusHour, planSync, GOOGLE_SCOPE } from '../lib/crm/google-calendar';
import { openSecret, sealAvailable, sealSecret } from '../lib/crm/secret-box';

const task = (o: Partial<{ id: string; title: string; due_date: string | null; due_time: string | null; done_at: string | null }> & { id: string }) =>
  ({ title: 'Úloha', note: 'tajná poznámka', due_date: '2026-12-30', due_time: null, done_at: null, ...o });

describe('Google kalendár: udalosti', () => {
  it('celodenná a hodinová udalosť, poznámka sa neodosiela', () => {
    expect(eventBody('A', '2026-12-31', null)).toMatchObject({ start: { date: '2026-12-31' }, end: { date: '2027-01-01' } });
    const t = eventBody('B', '2026-12-30', '14:30:00');
    expect(t.start).toEqual({ dateTime: '2026-12-30T14:30:00', timeZone: 'Europe/Bratislava' });
    expect(t.end).toEqual({ dateTime: '2026-12-30T15:30:00', timeZone: 'Europe/Bratislava' });
    expect(JSON.stringify(desiredEvents([task({ id: '1' })], []))).not.toContain('tajná');
  });
  it('23:xx končí 23:59, nie po polnoci', () => { expect(plusHour('23:15')).toBe('23:59'); expect(plusHour('08:05')).toBe('09:05'); });
  it('žiadna hotová úloha ani úloha bez termínu', () => {
    const d = desiredEvents([task({ id: 'a' }), task({ id: 'b', done_at: 'x' }), task({ id: 'c', due_date: null })], [{ id: 'd1', mandate_id: 'm', due_date: '2026-12-31', title: 'Rezervácia: byt' }]);
    expect([...d.keys()]).toEqual(['task:a', 'deadline:d1']);
  });
});

describe('Google kalendár: plán synchronizácie', () => {
  it('vytvorí nové, zmení zmenené, zmaže zaniknuté a nezmenené nechá', () => {
    const d = desiredEvents([task({ id: 'new' }), task({ id: 'same' }), task({ id: 'chg', title: 'Nový názov' })], []);
    const same = d.get('task:same')!;
    const plan = planSync(d, [
      { kind: 'task', id: 'same', googleId: 'g1', hash: same.hash },
      { kind: 'task', id: 'chg', googleId: 'g2', hash: 'stary' },
      { kind: 'task', id: 'gone', googleId: 'g3', hash: 'x' },
    ]);
    expect(plan.create.map((x) => x.id)).toEqual(['new']);
    expect(plan.update.map((x) => [x.id, x.googleId])).toEqual([['chg', 'g2']]);
    expect(plan.remove.map((x) => x.id)).toEqual(['gone']);
  });
});

describe('Google kalendár: nastavenie a prihlásenie', () => {
  it('skrytý bez premenných', () => {
    expect(googleConfigured({})).toBe(false);
    expect(googleConfigured({ GOOGLE_CLIENT_ID: 'a', GOOGLE_CLIENT_SECRET: ' ' })).toBe(false);
    expect(googleConfigured({ GOOGLE_CLIENT_ID: 'a', GOOGLE_CLIENT_SECRET: 'b' })).toBe(true);
  });
  it('adresa súhlasu žiada len zápis udalostí a offline prístup', () => {
    const u = new URL(googleAuthUrl('cid', googleRedirectUri('https://rozia.example/'), 'st'));
    expect(u.searchParams.get('scope')).toBe(GOOGLE_SCOPE);
    expect(GOOGLE_SCOPE).toBe('https://www.googleapis.com/auth/calendar.events');
    expect(u.searchParams.get('access_type')).toBe('offline');
    expect(u.searchParams.get('redirect_uri')).toBe('https://rozia.example/api/google/callback');
    expect(u.searchParams.get('state')).toBe('st');
  });
});

describe('secret-box (token Google v databáze)', () => {
  const env = { ROZIA_FILE_KEY: `k1:${randomBytes(32).toString('base64')}` };
  it('zašifruje, otvorí len pre správneho vlastníka a bez kľúča nič neuloží', () => {
    const s = sealSecret('1//refresh', 'staff-1', env);
    expect(s).not.toContain('refresh');
    expect(openSecret(s, 'staff-1', env)).toBe('1//refresh');
    expect(() => openSecret(s, 'staff-2', env)).toThrow();
    expect(() => sealSecret('x', 'staff-1', {})).toThrow();
    expect(sealAvailable({})).toBe(false);
    expect(sealAvailable(env)).toBe(true);
  });
});

describe('migrácia 0070', () => {
  const sql = readFileSync(new URL('../supabase/migrations/0070_google_calendar.sql', import.meta.url), 'utf8');
  it('token nečíta prihlásený, zápis len server', () => {
    expect(sql).toMatch(/revoke all on google_calendar_links from anon, authenticated;/);
    expect(sql).toMatch(/grant select \(staff_id, calendar_id, created_at, last_sync_at, last_error\) on google_calendar_links to authenticated;/);
    expect(sql).not.toMatch(/grant select[^;]*enc_token[^;]*to authenticated/);
    expect(sql).toMatch(/revoke all on google_calendar_events from anon, authenticated;/);
  });
});

describe('Google kalendár: vlastné udalosti', () => {
  const ev = (o: Partial<{ id: string; title: string; start_date: string; end_date: string; start_time: string | null; end_time: string | null }> = {}) =>
    ({ id: 'e1', title: 'Dovolenka', start_date: '2026-12-28', end_date: '2026-12-30', start_time: null, end_time: null, ...o });
  it('celodenná viacdňová končí deň po poslednom dni', () => {
    expect(spanBody(ev())).toMatchObject({ start: { date: '2026-12-28' }, end: { date: '2026-12-31' } });
  });
  it('s časom: koniec podľa end_time, bez neho o hodinu (jeden deň)', () => {
    expect(spanBody(ev({ start_date: '2026-12-28', end_date: '2026-12-28', start_time: '09:00:00' })).end).toEqual({ dateTime: '2026-12-28T10:00:00', timeZone: 'Europe/Bratislava' });
    expect(spanBody(ev({ start_time: '09:00:00', end_time: '17:30:00' })).end).toEqual({ dateTime: '2026-12-30T17:30:00', timeZone: 'Europe/Bratislava' });
  });
  it('udalosti sa zaradia ako event a poznámka sa nikdy neposiela', () => {
    const d = desiredEvents([], [], [{ ...ev(), note: 'tajná poznámka' } as never]);
    expect([...d.keys()]).toEqual(['event:e1']);
    expect(JSON.stringify([...d.values()])).not.toContain('tajná');
  });
});
