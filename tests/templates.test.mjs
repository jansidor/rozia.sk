import { describe, expect, it } from 'vitest';
import { buildTemplatesSql, classify, cleanTitle, planLibrary, storagePath } from '../scripts/lib/templates.mjs';

const f = (path, text = path) => ({ path, content: Buffer.from(text) });

describe('cleanTitle', () => {
  it('odstráni príponu, verziu a označenie kópie', () => {
    expect(cleanTitle('Trojdohoda byt v2.5.docx')).toBe('Trojdohoda byt');
    expect(cleanTitle('Zmluva o spolupráci sprostredkovateľov 1.1.docx')).toBe('Zmluva o spolupráci sprostredkovateľov');
    expect(cleanTitle('Záznam o vykonanej obhliadke v1.0 (2).doc')).toBe('Záznam o vykonanej obhliadke');
    expect(cleanTitle('PNZ - kópia.docx')).toBe('PNZ');
  });
});

describe('classify', () => {
  const c = (p) => classify(p);
  it('zmluvy o sprostredkovaní predaja tvoria rodinu a rozlíšia variant', () => {
    const a = c('zmluvy o sprostredkovaní/Zmluva o sprostredkovaní predaja v priestoroch exkluzívna 1.3.docx');
    expect(a).toMatchObject({ family: 'zmluva-o-sprostredkovani-predaja', variant_label: 'v priestoroch, exkluzívna', action: 'import' });
    expect(a.code).toBe('zmluva-o-sprostredkovani-predaja-v-priestoroch-exkluzivna');
    const b = c('zmluvy o sprostredkovaní/Zmluva o sprostredkovaní predaja mimo priestorov neexkluzívna 1.3.docx');
    expect(b.variant_label).toBe('mimo priestorov, neexkluzívna');
    expect(b.code).not.toBe(a.code);
  });
  it('prenájom a N+ idú do rodiny prenájmu', () => {
    expect(c('zmluvy o sprostredkovaní/Zmluva o sprostredkovaní prenájmu v priestoroch exkluzívna 1.2.docx').family).toBe('zmluva-o-sprostredkovani-prenajmu');
    expect(c('Nájom plus/Dohoda o sprostredkovaní nájmu N+.docx')).toMatchObject({ family: 'zmluva-o-sprostredkovani-prenajmu', variant_label: 'N+' });
  });
  it('kúpa a elektronická zmluva majú vlastné kódy bez rodiny', () => {
    expect(c('zmluvy o sprostredkovaní/Zmluva o sprostredkovaní kúpa mimo priestorov 1.2.docx')).toMatchObject({ code: 'zmluva-o-sprostredkovani-kupa-mimo-priestorov', family: null });
    expect(c('zmluvy o sprostredkovaní/Elektronická zmluva 2 text e-mailu.docx').code).toBe('elektronicka-zmluva-2');
    expect(c('zmluvy o sprostredkovaní/Elektronická sprostredkovateľská zmluva 3_PRILOHY 1.3.docx')).toMatchObject({ code: 'elektronicka-zmluva-3', family: null });
  });
  it('AML, PNZ, obhliadka, protokol, pracovné listy', () => {
    expect(c('AML dokument/AML dotazník maklér.docx').code).toBe('aml-dotaznik-makler');
    expect(c('Požiadavka na zmluvu/PNZ.docx').code).toBe('pnz-poziadavka-na-zmluvu');
    expect(c('Obhliadkový protokol/Záznam o vykonanej obhliadke v1.0.doc')).toMatchObject({ code: 'zaznam-o-obhliadke', action: 'convert' });
    expect(c('Protokolárne odovzdanie po predaji/Preberací protokol predaj.doc').code).toBe('preberaci-protokol-predaj');
    expect(c('pracovný list/pracovný list komerčný priestor.doc').code).toBe('pracovny-list-komercny-priestor');
    expect(c('pracovný list/pracovný list dom.doc').code).toBe('pracovny-list-dom');
  });
  it('plnomocenstvá a prepisy energií a vody', () => {
    expect(c('Prepis SSE a SSD/Plnomocenstvo prehlásenie energií byt 1.3.docx').code).toBe('plnomocenstvo-prehlasenie-energii-byt');
    expect(c('Plnomocenstvo/Plnomocenstvo prevod domu 1.3.docx').code).toBe('plnomocenstvo-prevod-domu');
    expect(c('Prepis SPP/Žiadosť o zmenu odberateľa plyn.pdf')).toMatchObject({ family: 'prepis-plynu', action: 'import' });
    expect(c('Prepis SSE a SSD/Žiadosť o zmenu užívateľa.pdf').family).toBe('prepis-elektriny');
    expect(c('Nájom plus/Informácia o blížiacom sa uplynutí doby nájmu.docx').family).toBeNull();
    expect(c('Nájom plus/Doplnkove-sluzby-cennik (1).docx').code).toBe('cennik-doplnkovych-sluzieb');
    expect(c('Prepis SPP/1990_Ziadost_o_zmenu_odberatela_plynu_prepis_DO_a_MPO.pdf').family).toBe('prepis-plynu');
    expect(c('Vodárenská spoločnosť/Prihláška odberu vody.pdf').family).toBe('prepis-vody');
  });
  it('rezervácie podľa typu', () => {
    expect(c('Rezervácia nehnuteľnosti/Trojdohoda pozemok v2.5.docx')).toMatchObject({ code: 'trojdohoda-pozemok', family: 'trojdohoda' });
    expect(c('Rezervácia nehnuteľnosti/Express dohoda byt v2.3.docx')).toMatchObject({ code: 'express-dohoda-byt', family: 'express-dohoda' });
  });
  it('preskočí logá, xlsx a dohody s obchodným zástupcom', () => {
    expect(c('logá/logo biele.png').action).toBe('skip');
    expect(c('Manažérstvo/Dohoda s obchodným zástupcom počas školenia.xlsx').action).toBe('skip');
    expect(c('Manažérstvo/Dohoda s obchodným zástupcom.docx').action).toBe('skip');
    expect(c('Nájom plus/Logo N-PLUS.pdf').action).toBe('import');
  });
  it('neznámy názov dostane kód z názvu a nemá pravidlo', () => {
    const o = c('Ostatné/Žiadosť o vydanie ÚPI.docx');
    expect(o.rule).toBeNull();
    expect(o.code).toBe('ziadost-o-vydanie-upi');
  });
});

describe('planLibrary', () => {
  it('odstráni duplikáty podľa obsahu a spočíta súhrn', () => {
    const { items, summary } = planLibrary([
      f('Obhliadkový protokol/Záznam o vykonanej obhliadke v1.0.docx', 'A'),
      f('Obhliadkový protokol/Záznam o vykonanej obhliadke v1.0 (1).docx', 'A'),
      f('Obhliadkový protokol/Záznam o vykonanej obhliadke v1.0 (2).docx', 'A'),
      f('AML dokument/AML dotazník maklér.docx', 'B'),
      f('logá/logo.png', 'C'),
      f('Starý/formular.doc', 'D'),
    ]);
    expect(summary).toMatchObject({ files: 6, import: 2, skip_duplicates: 2, skip_other: 1, need_conversion: 1 });
    expect(items.filter((i) => i.action === 'import').map((i) => i.code).sort()).toEqual(['aml-dotaznik-makler', 'zaznam-o-obhliadke']);
  });
  it('kolíziu kódov (rôzny obsah) vyrieši príponou so súčtom a nahlási', () => {
    const { items, summary } = planLibrary([
      f('A/Trojdohoda byt v2.5.docx', '1'),
      f('B/Trojdohoda byt v2.4.docx', '2'),
    ]);
    expect(summary.code_collisions).toBe(1);
    const codes = items.map((i) => i.code);
    expect(new Set(codes).size).toBe(2);
  });
  it('rodiny sa zhromaždia v súhrne', () => {
    const { summary } = planLibrary([
      f('z/Zmluva o sprostredkovaní predaja v priestoroch exkluzívna 1.3.docx', '1'),
      f('z/Zmluva o sprostredkovaní predaja mimo priestorov exkluzívna 1.3.docx', '2'),
      f('p/Trojdohoda dom v2.5.docx', '3'),
    ]);
    expect(summary.families).toEqual(['trojdohoda', 'zmluva-o-sprostredkovani-predaja']);
  });
});

describe('buildTemplatesSql', () => {
  const { items } = planLibrary([f("AML dokument/AML dotazník maklér.docx", 'x'), f("Ostatné/Dohoda O'Brien.pdf", 'y'), f('logá/a.png', 'z')]);
  const sql = buildTemplatesSql(items, { generatedAt: new Date('2026-12-02T10:00:00Z') });
  it('je idempotentné, preskočené súbory nevloží a apostrofy zdvojí', () => {
    expect(sql).toContain('on conflict (code, version) do nothing');
    expect(sql).toContain("'najbyvanie-duplikat'");
    expect(sql).toContain("O''Brien");
    expect(sql).not.toContain('a.png');
    expect(sql).toContain("'pdf'");
  });
  it('cesta v úložisku je bezpečná (bez medzier a diakritiky)', () => {
    const p = storagePath(items.find((i) => i.code === 'aml-dotaznik-makler'));
    expect(p).toBe('templates/aml-dotaznik-makler/v1/aml-dotaznik-makler.docx');
    expect(p).toMatch(/^[a-z0-9/._-]+$/);
  });
});
