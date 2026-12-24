import { describe, expect, it } from 'vitest';
import { CRM_CONFIRM, CRM_FORGOT, CRM_HOME, CRM_LOGIN, crmRedirect, isEmailLinkType, isTokenHash, passwordProblem } from '../lib/crm/guard';
import { navFor, isRole, ROLE_LABEL } from '../lib/crm/nav';
import { readdirSync, readFileSync } from 'node:fs';
import { friendlyError, GENERIC_ERROR, INTERNAL, KNOWN } from '../lib/crm/errors';
import { mailHref } from '../components/crm-ui';

describe('prístup do CRM (crmRedirect)', () => {
  it('neprihlásený ide na prihlásenie', () => {
    expect(crmRedirect('/crm/', false)).toBe(CRM_LOGIN);
    expect(crmRedirect('/crm/ocenenia/', false)).toBe(CRM_LOGIN);
    expect(crmRedirect('/crm/financovanie/abc/', false)).toBe(CRM_LOGIN);
  });
  it('prihlasovacia stránka je pre neprihláseného dostupná, s lomkou aj bez nej', () => {
    expect(crmRedirect('/crm/login/', false)).toBeNull();
    expect(crmRedirect('/crm/login', false)).toBeNull();
  });
  it('prihlásený z prihlásenia ide na úvod, inde ostáva', () => {
    expect(crmRedirect('/crm/login/', true)).toBe(CRM_HOME);
    expect(crmRedirect('/crm/nepridelene/', true)).toBeNull();
  });
  it('zabudnuté heslo a potvrdenie odkazu z e-mailu sú dostupné bez prihlásenia', () => {
    expect(crmRedirect(CRM_FORGOT, false)).toBeNull();
    expect(crmRedirect('/crm/zabudnute-heslo', false)).toBeNull();
    expect(crmRedirect(CRM_CONFIRM, false)).toBeNull();
    expect(crmRedirect('/crm/auth/confirm', false)).toBeNull();
    expect(crmRedirect('/crm/auth/', false)).toBe(CRM_LOGIN);
    expect(crmRedirect('/crm/ucet/', false)).toBe(CRM_LOGIN);
    expect(crmRedirect('/crm/tim/', false)).toBe(CRM_LOGIN);
  });
  it('podobná cesta nie je prihlasovacia stránka', () => {
    expect(crmRedirect('/crm/login-x/', false)).toBe(CRM_LOGIN);
    expect(crmRedirect('/crm/login/../ocenenia/', false)).toBe(CRM_LOGIN);
  });
});

describe('menu podľa roly', () => {
  it('maklér má svoje obrazovky, nie pridelenie ani financovanie', () => {
    const hrefs = navFor('broker').map((i) => i.href);
    expect(hrefs).toEqual(['/crm/transakcie/', '/crm/dopyty/', '/crm/ocenenia/', '/crm/nepridelene/', '/crm/nabory/', '/crm/pipeline/', '/crm/ulohy/', '/crm/terminy/', '/crm/kalendar/', '/crm/inzeraty/', '/crm/klienti/', '/crm/vykon/', '/crm/provizie/', '/crm/faktury/', '/crm/dobropisy/', '/crm/dennik/', '/crm/aml/', '/crm/doklady/', '/crm/zmluvy/', '/crm/sablony/', '/crm/disk/', '/crm/akademia/', '/crm/spravy/', '/crm/notifikacie/', '/crm/pomoc/']);
  });
  it('admin má pridelenie, dopyty z webu, nábory, financovanie, provízie, faktúry, denník, šablóny, tím a nastavenia', () => {
    expect(navFor('admin').map((i) => i.href)).toEqual(['/crm/pridelenie/', '/crm/transakcie/', '/crm/dopyty/', '/crm/nabory/', '/crm/pipeline/', '/crm/ulohy/', '/crm/terminy/', '/crm/kalendar/', '/crm/inzeraty/', '/crm/klienti/', '/crm/financovanie/', '/crm/vykon/', '/crm/provizie/', '/crm/faktury/', '/crm/dobropisy/', '/crm/dennik/', '/crm/aml/', '/crm/doklady/', '/crm/pravnik/', '/crm/zmluvy/', '/crm/sablony/', '/crm/disk/', '/crm/tim/', '/crm/pobocky/', '/crm/akademia/', '/crm/nastavenia/', '/crm/hlasenia/', '/crm/spravy/', '/crm/notifikacie/', '/crm/pomoc/']);
  });
  it('financie majú financovanie, faktúry a pomoc', () => {
    expect(navFor('finance').map((i) => i.href)).toEqual(['/crm/financovanie/', '/crm/faktury/', '/crm/dobropisy/', '/crm/spravy/', '/crm/notifikacie/', '/crm/pomoc/']);
  });
  it('každá rola má popis a neznáma hodnota nie je rola', () => {
    expect(Object.keys(ROLE_LABEL).sort()).toEqual(['admin', 'broker', 'finance', 'lawyer']);
    expect(isRole('broker')).toBe(true);
    expect(isRole('superadmin')).toBe(false);
    expect(isRole(undefined)).toBe(false);
  });
});

describe('chybové hlásenia', () => {
  it('známe hlásenie z databázy sa zobrazí', () => {
    expect(friendlyError('Limit: 1 prevzatie z Nepridelených za 24 hodín')).toBe('Limit: 1 prevzatie z Nepridelených za 24 hodín');
    expect(friendlyError('  Ocenenie nie je voľné alebo patrí inej pobočke ')).toBe('Ocenenie nie je voľné alebo patrí inej pobočke');
  });
  it('technická alebo neznáma chyba sa nahradí všeobecnou vetou (nič interné sa neukáže)', () => {
    expect(friendlyError('permission denied for function audit')).toBe(GENERIC_ERROR);
    expect(friendlyError('duplicate key value violates unique constraint "valuations_source_source_id_key"')).toBe(GENERIC_ERROR);
    expect(friendlyError('')).toBe(GENERIC_ERROR);
    expect(friendlyError(undefined)).toBe(GENERIC_ERROR);
    expect(friendlyError(null)).toBe(GENERIC_ERROR);
  });
});

describe('hlásenia z databázy sú zaradené', () => {
  it('každé hlásenie raise exception v migráciách je medzi známymi alebo internými', () => {
    const dir = new URL('../supabase/migrations/', import.meta.url);
    const messages = new Set<string>();
    for (const f of readdirSync(dir).filter((n) => n.endsWith('.sql'))) {
      for (const m of readFileSync(new URL(f, dir), 'utf8').matchAll(/raise exception '([^']*)'/g)) messages.add(m[1] as string);
    }
    expect(messages.size).toBeGreaterThan(20);
    const unclassified = [...messages].filter((m) => !KNOWN.includes(m) && !INTERNAL.includes(m));
    expect(unclassified).toEqual([]);
  });
  it('žiadne hlásenie nie je zároveň známe aj interné', () => {
    expect(KNOWN.filter((m) => INTERNAL.includes(m))).toEqual([]);
  });
});

describe('mailHref', () => {
  it('obyčajný e-mail ostane čitateľný', () => {
    expect(mailHref('jan.novak@example.sk')).toBe('mailto:jan.novak@example.sk');
  });
  it('e-mail od klienta nevie pridať hlavičky (bcc, subject, body)', () => {
    const href = mailHref('a?bcc=zly@example.sk&subject=x@example.sk');
    expect(href.startsWith('mailto:a%3Fbcc')).toBe(true);
    expect(href).not.toContain('?');
    expect(href).not.toContain('&');
  });
});

describe('odkaz z e-mailu a nové heslo', () => {
  it('povolené sú len pozvánka a obnova hesla', () => {
    expect(isEmailLinkType('invite')).toBe(true);
    expect(isEmailLinkType('recovery')).toBe(true);
    expect(isEmailLinkType('signup')).toBe(true);
    expect(isEmailLinkType('magiclink')).toBe(true);
    expect(isEmailLinkType('email_change')).toBe(true);
    expect(isEmailLinkType('foo')).toBe(false);
    expect(isEmailLinkType(null)).toBe(false);
  });
  it('jednorazový kód z odkazu má bezpečný tvar (aj pkce_)', () => {
    expect(isTokenHash('pkce_0123456789abcdef')).toBe(true);
    expect(isTokenHash('a1B2c3D4e5')).toBe(true);
    expect(isTokenHash('kratky')).toBe(false);
    expect(isTokenHash('x'.repeat(201))).toBe(false);
    expect(isTokenHash('abc/../def12')).toBe(false);
    expect(isTokenHash(undefined)).toBe(false);
  });
  it('heslo má aspoň 10 a najviac 72 znakov a obe polia sa zhodujú', () => {
    expect(passwordProblem('kratke', 'kratke')).not.toBeNull();
    expect(passwordProblem('x'.repeat(73), 'x'.repeat(73))).not.toBeNull();
    expect(passwordProblem('dlhe-heslo-1', 'dlhe-heslo-2')).toBe('Heslá sa nezhodujú.');
    expect(passwordProblem('dlhe-heslo-1', 'dlhe-heslo-1')).toBeNull();
  });
});
