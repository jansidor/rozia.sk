import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('PWA manifest CRM', () => {
  const m = JSON.parse(readFileSync('public/rozia-crm.webmanifest', 'utf8'));
  it('je obmedzený na /crm/ a spúšťa sa samostatne', () => {
    expect(m.scope).toBe('/crm/');
    expect(m.start_url.startsWith('/crm/')).toBe(true);
    expect(m.display).toBe('standalone');
    for (const sc of m.shortcuts) expect(sc.url.startsWith('/crm/')).toBe(true);
  });
  it('ikony existujú vrátane maskable', () => {
    for (const i of m.icons) expect(existsSync(`public${i.src}`)).toBe(true);
    expect(m.icons.some((i: { purpose: string }) => i.purpose === 'maskable')).toBe(true);
  });
});
