import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { HELP_SECTIONS, helpFor } from '../lib/crm/help';
import { navFor, type StaffRole } from '../lib/crm/nav';

const ROLES: StaffRole[] = ['broker', 'admin', 'finance', 'lawyer'];
const pageFile = (href: string) => `app/crm/(app)${href.replace('/crm', '')}page.tsx`;

describe('Pomoc', () => {
  it('oddiely majú jedinečné id a nejaký obsah', () => {
    const ids = HELP_SECTIONS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const s of HELP_SECTIONS) expect((s.body?.length ?? 0) + (s.steps?.length ?? 0)).toBeGreaterThan(0);
  });
  it('každý odkaz vedie na existujúcu stránku', () => {
    for (const s of HELP_SECTIONS) if (s.link) expect(existsSync(pageFile(s.link.href)), s.link.href).toBe(true);
  });
  it('odkaz v oddiele vedie len na stránku, ktorú daná rola má v menu (alebo Môj účet)', () => {
    for (const role of ROLES) {
      const allowed = new Set([...navFor(role).map((i) => i.href), '/crm/ucet/']);
      for (const s of helpFor(role)) if (s.link) expect(allowed.has(s.link.href), `${role}: ${s.link.href}`).toBe(true);
    }
  });
  it('rodné čísla sa nespomínajú ako údaj, ktorý sa ukladá', () => {
    const text = HELP_SECTIONS.flatMap((s) => [...(s.body ?? [])]).join(' ');
    expect(text).toContain('nezadávajte');
  });
});
