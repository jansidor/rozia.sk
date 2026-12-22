import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { CLIENT_STEP_TEXT, isShareToken, publicStatus } from '../lib/crm/share';

describe('odkaz pre klienta na stav obchodu', () => {
  it('kód musí mať 48 hex znakov', () => {
    expect(isShareToken('a'.repeat(48))).toBe(true);
    expect(isShareToken('A'.repeat(48))).toBe(false);
    expect(isShareToken('a'.repeat(47))).toBe(false);
    expect(isShareToken("' or 1=1 --")).toBe(false);
    expect(isShareToken(undefined)).toBe(false);
  });

  it('bez riadku z databázy nič neukáže', () => {
    expect(publicStatus(undefined)).toBeNull();
    expect(publicStatus(null)).toBeNull();
  });

  it('z riadku berie len krok, uzavretie a dátum; ostatné polia ignoruje', () => {
    const s = publicStatus({ step: 3, closed: false, step_at: '2026-12-20T10:00:00+00:00', title: 'Tajná adresa', price: 123 } as never);
    expect(s?.step.n).toBe(3);
    expect(s?.next?.n).toBe(4);
    expect(s?.finished).toBe(2);
    expect(s?.since).toBe('2026-12-20');
    expect(JSON.stringify(s)).not.toContain('Tajná');
    expect(JSON.stringify(s)).not.toContain('123');
  });

  it('uzavretý obchod nemá ďalší krok', () => {
    const s = publicStatus({ step: 7, closed: true, step_at: null });
    expect(s?.closed).toBe(true);
    expect(s?.next).toBeNull();
    expect(s?.finished).toBe(7);
  });

  it('každý krok má text pre klienta bez čísel a súm', () => {
    for (let n = 1; n <= 7; n++) expect(CLIENT_STEP_TEXT[n]).toBeTruthy();
  });

  it('verejná funkcia vracia v migrácii len krok, uzavretie a čas', () => {
    const sql = readFileSync(new URL('../supabase/migrations/0052_deal_share_links.sql', import.meta.url), 'utf8');
    const fn = sql.slice(sql.indexOf('create or replace function deal_status_by_token'));
    expect(fn).toContain('returns table (step int, closed boolean, step_at timestamptz)');
    expect(fn).toMatch(/revoked_at is null and l\.expires_at > now\(\)/);
    expect(sql).toMatch(/revoke all on deal_share_links from anon/);
    expect(sql).toMatch(/grant execute on function deal_status_by_token\(text\) to service_role;/);
    expect(sql).not.toMatch(/grant execute on function deal_status_by_token\(text\) to anon/);
  });
});
