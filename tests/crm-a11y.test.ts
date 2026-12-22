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

describe('prístupnosť CRM, druhá časť', () => {
  const sidebar = readFileSync('components/crm-sidebar.tsx', 'utf8');
  it('mobilné menu drží fokus v paneli', () => {
    expect(sidebar).toContain("e.key === 'Tab'");
    expect(sidebar).toContain('ref={panel}');
  });
  it('po navigácii ide fokus na hlavný obsah', () => {
    expect(sidebar).toContain("getElementById('crm-obsah')?.focus");
  });
  it('popisky, hlášky a tlačidlá nemajú písmo pod 16 px', () => {
    for (const f of ['components/ui/field.tsx', 'components/crm-ui.tsx', 'components/ui/button.tsx', 'components/crm-sidebar.tsx', 'app/crm/login/page.tsx', 'app/crm/zabudnute-heslo/page.tsx']) {
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/\btext-(sm|xs)\b|text-\[1[0-5]px\]/);
    }
  });
});
