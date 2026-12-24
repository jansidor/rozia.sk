import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { ASSISTANT_SYSTEM, PAGE_GUIDE, allowedLinks, rateLimited, sanitizeAnswer, sanitizeQuestion, sanitizeTurns, HOURLY_LIMIT } from '../lib/crm/assistant';
import { navFor, type StaffRole } from '../lib/crm/nav';

const ROLES: StaffRole[] = ['broker', 'admin', 'finance', 'lawyer'];
const pageFile = (href: string) => `app/crm/(app)${href.replace('/crm', '')}page.tsx`;

describe('AI pomocník v Pomoci', () => {
  it('každá stránka v menu každej roly má popis', () => {
    for (const r of ROLES) for (const i of navFor(r)) expect(PAGE_GUIDE[i.href], i.href).toBeTruthy();
  });
  it('popisy stránok vedú na existujúce stránky', () => {
    for (const href of Object.keys(PAGE_GUIDE)) expect(existsSync(pageFile(href)), href).toBe(true);
  });
  it('prompt obsahuje len stránky a návod roly', () => {
    const lawyer = ASSISTANT_SYSTEM('lawyer');
    expect(lawyer).toContain('/crm/pravnik/');
    expect(lawyer).not.toContain('/crm/provizie/');
    expect(lawyer).not.toContain('Prideľovanie ocenení');
    expect(ASSISTANT_SYSTEM('admin')).toContain('/crm/tim/');
  });
  it('z otázky vymaže rodné číslo, e-mail a telefón', () => {
    const t = sanitizeQuestion('Klient 850101/1234, jan@example.com, +421 905 123 456, 0905 123 456');
    expect(t).not.toMatch(/850101|example\.com|905/);
  });
  it('otázku skráti', () => expect(sanitizeQuestion('a'.repeat(5000)).length).toBe(600));
  it('história: strieda sa, končí otázkou, neplatné je null', () => {
    expect(sanitizeTurns([{ role: 'user', content: 'ahoj' }])).toEqual([{ role: 'user', content: 'ahoj' }]);
    expect(sanitizeTurns([{ role: 'assistant', content: 'x' }])).toBeNull();
    expect(sanitizeTurns([])).toBeNull();
    expect(sanitizeTurns('x')).toBeNull();
    expect(sanitizeTurns([{ role: 'user', content: 'a' }, { role: 'user', content: 'b' }])).toBeNull();
    expect(sanitizeTurns([{ role: 'system', content: 'a' }])).toBeNull();
  });
  it('odpoveď je bez markdownu a HTML', () => expect(sanitizeAnswer('**Ahoj** <b>x</b>')).not.toMatch(/\*|</));
  it('odkazy len z menu roly', () => {
    expect(allowedLinks('lawyer')).not.toContain('/crm/provizie/');
    expect(allowedLinks('broker')).toContain('/crm/provizie/');
  });
  it('limit otázok za hodinu', () => {
    const now = Date.now();
    for (let i = 0; i < HOURLY_LIMIT; i++) expect(rateLimited('u1', now)).toBe(false);
    expect(rateLimited('u1', now)).toBe(true);
    expect(rateLimited('u1', now + 3_700_000)).toBe(false);
  });
});

import { pageNote } from '../lib/crm/assistant';
describe('pageNote', () => {
  it('pozná stránku roly aj podstránku', () => {
    expect(pageNote('broker', '/crm/kalendar/')).toContain('/crm/kalendar/');
    expect(pageNote('broker', '/crm/nabory/123/')).toContain('/crm/nabory/');
  });
  it('cudziu alebo neplatnú stránku ignoruje', () => {
    expect(pageNote('lawyer', '/crm/provizie/')).toBe('');
    expect(pageNote('broker', 42)).toBe('');
    expect(pageNote('broker', '<script>')).toBe('');
  });
});
