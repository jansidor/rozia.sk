import { describe, expect, it } from 'vitest';
import { clientIp, throttleKey } from '../lib/throttle';

const headers = (h: Record<string, string>) => (n: string) => h[n] ?? null;

describe('limit formulárov webu', () => {
  it('berie x-real-ip, inak prvú adresu z x-forwarded-for', () => {
    expect(clientIp(headers({ 'x-real-ip': '203.0.113.7', 'x-forwarded-for': '1.1.1.1' }))).toBe('203.0.113.7');
    expect(clientIp(headers({ 'x-forwarded-for': '198.51.100.2, 10.0.0.1' }))).toBe('198.51.100.2');
    expect(clientIp(headers({ 'x-forwarded-for': '2001:DB8::1' }))).toBe('2001:db8::1');
  });
  it('bez adresy alebo s nezmyslom limit neuplatní', () => {
    expect(clientIp(headers({}))).toBeNull();
    expect(clientIp(headers({ 'x-real-ip': 'abc; drop' }))).toBeNull();
  });
  it('kľúč je HMAC (64 hex), nie IP adresa, a závisí od tajomstva', () => {
    const k = throttleKey('203.0.113.7', 's1');
    expect(k).toMatch(/^[0-9a-f]{64}$/);
    expect(k).not.toContain('203');
    expect(throttleKey('203.0.113.7', 's2')).not.toBe(k);
    expect(throttleKey('203.0.113.7', 's1')).toBe(k);
  });
});
