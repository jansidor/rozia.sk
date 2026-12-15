import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(p, 'utf8');

describe('prístupnosť CRM', () => {
  const layout = read('app/crm/(app)/layout.tsx');
  it('odkaz „Preskočiť na obsah“ mieri na hlavný obsah', () => {
    expect(layout).toContain('href="#crm-obsah"');
    expect(layout).toMatch(/<main id="crm-obsah" tabIndex=\{-1\}/);
    expect(read('app/globals.css')).toContain('.skip-link:focus');
  });
  it('odhlásenie a menu majú textový názov', () => {
    expect(layout).toContain('aria-label="Odhlásiť"');
    expect(read('components/crm-sidebar.tsx')).toContain('aria-label="Zavrieť menu"');
  });
  it('pohyb sa pri obmedzenom pohybe vypína', () => {
    const css = read('app/crm/motion.css');
    expect(css).toContain('prefers-reduced-motion: reduce');
    expect(css).toContain('prefers-reduced-motion: no-preference');
  });
  it('chyby formulára sa oznamujú čítačkám', () => {
    expect(read('components/crm-ui.tsx')).toContain("role={error ? 'alert' : 'status'}");
  });
});
