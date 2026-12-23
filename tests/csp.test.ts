import { describe, expect, it } from 'vitest';
import { crmCsp, makeNonce } from '../lib/crm/csp';

describe('CSP pre CRM', () => {
  it('skripty len s nonce, bez unsafe-inline a unsafe-eval; bez vkladania do rámcov', () => {
    const csp = crmCsp('abc', { supabaseUrl: 'https://x.supabase.co/' });
    const script = csp.split('; ').find((d) => d.startsWith('script-src '))!;
    expect(script).toContain("'nonce-abc'");
    expect(script).not.toContain("'unsafe-inline'");
    expect(script).not.toContain("'unsafe-eval'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).toContain('img-src \'self\' data: blob: https://x.supabase.co;');
    expect(csp).toContain("connect-src 'self' https://x.supabase.co;"); // priame nahratie dokumentov do úložiska
  });
  it('vývoj povolí eval a websocket (HMR), produkcia nie', () => {
    expect(crmCsp('n', { dev: true })).toContain("'unsafe-eval'");
    expect(crmCsp('n', { dev: true })).toContain('ws:');
    expect(crmCsp('n')).toContain('upgrade-insecure-requests');
  });
  it('neplatná adresa Supabase sa vynechá; nonce je zakaždým iný', () => {
    expect(crmCsp('n', { supabaseUrl: 'nie je url' })).toContain("img-src 'self' data: blob:;");
    expect(crmCsp('n', { supabaseUrl: 'nie je url' })).toContain("connect-src 'self';");
    const a = makeNonce();
    expect(a).toMatch(/^[A-Za-z0-9+/]{22}==$/);
    expect(makeNonce()).not.toBe(a);
  });
});

import { academyUrl } from '../lib/crm/academy';
describe('NB Akadémia', () => {
  it('frame-src je predvolene zakázaný a povolí len nastavený pôvod', () => {
    expect(crmCsp('a')).toContain("frame-src 'none'");
    expect(crmCsp('a', { academyUrl: 'https://akademia.example.sk/login/' })).toContain('frame-src https://akademia.example.sk;');
  });
  it('akceptuje len https adresu bez prihlasovacích údajov', () => {
    expect(academyUrl('http://x.sk')).toBeNull();
    expect(academyUrl('https://u:p@x.sk')).toBeNull();
    expect(academyUrl('nie url')).toBeNull();
    expect(academyUrl('https://x.sk/')).toBe('https://x.sk/');
  });
});
