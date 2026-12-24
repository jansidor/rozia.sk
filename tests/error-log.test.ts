import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { cleanDigest, normalizeRoute, scrubMessage } from '../lib/crm/error-log';

describe('záznam pádov', () => {
  it('cesta sa zovšeobecní: bez parametrov a id', () => {
    expect(normalizeRoute('/crm/klienti/3f2b8a52-1c3d-4e5f-8a9b-0c1d2e3f4a5b/?q=Novak#x')).toBe('/crm/klienti/[id]/');
    expect(normalizeRoute('/crm/nabory/123456')).toBe('/crm/nabory/[id]');
    expect(normalizeRoute('/crm/(app)/klienti/[id]/page')).toBe('/crm/(app)/klienti/[id]');
  });
  it('neplatná cesta dá koreň', () => {
    expect(normalizeRoute('https://evil.sk/x')).toBe('/');
    expect(normalizeRoute(42)).toBe('/');
    expect(normalizeRoute('/crm/<script>')).toBe('/');
  });
  it('text chyby neobsahuje e-mail, odkaz, uuid ani dlhé čísla', () => {
    const m = scrubMessage(new Error('Chyba pre jan@novak.sk na https://x.sk/a?b=1 id 3f2b8a52-1c3d-4e5f-8a9b-0c1d2e3f4a5b tel 0905123456'));
    expect(m).not.toMatch(/@|https?:|3f2b8a52|0905123456/);
    expect(m).toContain('[e-mail]');
  });
  it('text sa skracuje a prázdny dá náhradu', () => {
    expect(scrubMessage('x '.repeat(500)).length).toBeLessThanOrEqual(300);
    expect(scrubMessage(undefined)).toBe('Neznáma chyba');
  });
  it('digest je len krátky bezpečný reťazec', () => {
    expect(cleanDigest('1234567890')).toBe('1234567890');
    expect(cleanDigest('a b')).toBeNull();
    expect(cleanDigest(5)).toBeNull();
  });
  it('migrácia 0080: čítať smie len admin a zápis nie je pre authenticated priamo', () => {
    const sql = readFileSync('supabase/migrations/0080_error_logs.sql', 'utf8');
    expect(sql).toContain('using (app_is_admin())');
    expect(sql).toContain('revoke all on error_logs from anon, authenticated');
    expect(sql).toMatch(/grant execute on function log_error_system\(text, text, text, text\) to service_role/);
    expect(sql).not.toMatch(/grant (insert|update|delete)[^;]*error_logs/i);
  });
});
