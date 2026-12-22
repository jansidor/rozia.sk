import { describe, expect, it } from 'vitest';
import { downloadName, groupLatest, isTemplateCode, isTemplatePath } from '../lib/crm/templates';
// @ts-expect-error -- skript importu je čistý JS modul bez typov
import { storagePath } from '../scripts/lib/templates.mjs';

describe('knižnica šablón v CRM', () => {
  it('kód šablóny: len malé písmená, číslice a pomlčky', () => {
    expect(isTemplateCode('zmluva-o-sprostredkovani-predaja')).toBe(true);
    expect(isTemplateCode('preberaci-protokol-predaj-4a7598')).toBe(true);
    expect(isTemplateCode('../etc/passwd')).toBe(false);
    expect(isTemplateCode('Zmluva')).toBe(false);
    expect(isTemplateCode('-a')).toBe(false);
    expect(isTemplateCode('a'.repeat(121))).toBe(false);
    expect(isTemplateCode(undefined)).toBe(false);
  });
  it('podpíše sa len cesta v priečinku templates/ s príponou docx alebo pdf', () => {
    expect(isTemplatePath('templates/aml-dotaznik-makler/v1/aml-dotaznik-makler.docx')).toBe(true);
    expect(isTemplatePath('templates/a/v2/a.pdf')).toBe(true);
    expect(isTemplatePath('documents/klient/zmluva.docx')).toBe(false);
    expect(isTemplatePath('templates/a/v1/../../x.docx')).toBe(false);
    expect(isTemplatePath('templates/a/v1/a.exe')).toBe(false);
  });
  it('cesta zo skriptu importu prejde kontrolou servera', () => {
    const p = storagePath({ code: 'trojdohoda-byt', filename: 'Rezervačná trojdohoda byt v2.5.docx', ext: '.docx' });
    expect(isTemplatePath(p)).toBe(true);
  });
  it('názov súboru na stiahnutie', () => {
    expect(downloadName('pnz', 'docx')).toBe('pnz.docx');
    expect(downloadName('prepis-plynu', 'pdf')).toBe('prepis-plynu.pdf');
  });
  it('zoskupí najnovšie verzie podľa kategórie, Ostatné na konci', () => {
    const g = groupLatest([
      { code: 'b', version: 1, title: 'Šanón', category: 'Nájom plus', format: 'pdf' },
      { code: 'a', version: 1, title: 'Zmluva', category: 'Zmluvy', format: 'docx' },
      { code: 'a', version: 2, title: 'Zmluva v2', category: 'Zmluvy', format: 'docx' },
      { code: 'c', version: 1, title: 'Iné', category: null, format: 'docx' },
      { code: 'd', version: 1, title: 'Čestné vyhlásenie', category: 'Nájom plus', format: 'docx' },
    ]);
    expect(g.map((x) => x.category)).toEqual(['Nájom plus', 'Zmluvy', 'Ostatné']);
    expect(g[0]!.items.map((i) => i.title)).toEqual(['Čestné vyhlásenie', 'Šanón']);
    expect(g[1]!.items).toHaveLength(1);
    expect(g[1]!.items[0]!.version).toBe(2);
  });
});

import { groupBySection, sectionOf } from '../lib/crm/templates';
describe('sekcie a hľadanie v knižnici šablón', () => {
  const t = (code: string, title: string, category: string | null = null) => ({ code, title, category, version: 1, format: 'docx' });
  it('zaradí podľa zmyslu', () => {
    expect(sectionOf(t('a', 'Dohoda o sprostredkovani kupy - spotrebitel'))).toBe('Dohody o sprostredkovaní kúpy');
    expect(sectionOf(t('a', 'Dohoda o sprostredkovani predaja - v priestoroch'))).toBe('Dohody o sprostredkovaní predaja');
    expect(sectionOf(t('a', 'Dohoda o sprostredkovani nájmu N+', 'Nájom plus'))).toBe('Dohody o sprostredkovaní nájmu');
    expect(sectionOf(t('trojdohoda-byt', 'Rezervačná trojdohoda byt'))).toBe('Rezervácie');
    expect(sectionOf(t('x', 'ziadost o vydanie upi'))).toBe('Kataster a vecné bremená');
    expect(sectionOf(t('x', 'dohoda o zruseni vecneho bremena'))).toBe('Kataster a vecné bremená');
    expect(sectionOf(t('x', 'urgencia zapisu do katastra'))).toBe('Kataster a vecné bremená');
    expect(sectionOf(t('x', 'Žiadosť o zmenu odberateľa elektriny'))).toBe('Žiadosti');
    expect(sectionOf(t('x', 'Elektronická sprostredkovateľská zmluva 3 PRILOHY'))).toBe('Ostatné');
    expect(sectionOf(t('x', 'Prihláška odberu vody'))).toBe('Prihlášky a odhlášky');
    expect(sectionOf(t('x', 'Odhláška odberu vody'))).toBe('Prihlášky a odhlášky');
    expect(sectionOf(t('x', 'Plnomocenstvo prevod domu'))).toBe('Plnomocenstvá');
    expect(sectionOf(t('x', 'Pracovný list byt'))).toBe('Protokoly a pracovné listy');
    expect(sectionOf(t('x', 'Dodatok Zmena nájomného', 'Nájom plus'))).toBe('Nájom plus');
    expect(sectionOf(t('x', 'AML dotazník'))).toBe('Ostatné');
  });
  it('hľadá bez diakritiky a vo všetkých slovách', () => {
    const rows = [t('a', 'Rezervačná trojdohoda byt'), t('b', 'Rezervačná trojdohoda dom'), t('c', 'Pracovný list byt')];
    expect(groupBySection(rows, 'rezervacna BYT').flatMap((g) => g.items.map((i) => i.code))).toEqual(['a']);
    expect(groupBySection(rows, 'protokoly')).toHaveLength(1);
    expect(groupBySection(rows, 'zzz')).toEqual([]);
  });
});
