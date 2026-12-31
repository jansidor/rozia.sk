import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { strFromU8, unzipSync } from 'fflate';
import { DEFAULT_BROKER } from '../lib/crm/contract';
import {
  appendAfterLabel, describeProperty, resolveOwnership, eurWordsSk, fillHandoverXml, fillReservationDocx, fillReservationXml, propertyKind, reservationTemplateCode,
  type ReservationData,
} from '../lib/crm/reservation';
import { mergeLv, parseLvText, toStoredLv, type LvData } from '../lib/crm/lv';
import { parseStoredLv } from '../lib/crm/lv-stored';

const r = (t: string) => `<w:r><w:t xml:space="preserve">${t}</w:t></w:r>`;
const p = (...runs: string[]) => `<w:p>${runs.join('')}</w:p>`;
const tc = (inner = '<w:p/>', span = 1) => `<w:tc><w:tcPr><w:gridSpan w:val="${span}"/></w:tcPr>${inner}</w:tc>`;
const tr = (...cells: string[]) => `<w:tr>${cells.join('')}</w:tr>`;
const text = (xml: string) => [...xml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('');

const lv = {
  lvNo: '2471', district: 'Ružomberok', municipality: 'LIPTOVSKÁ TEPLÁ', cadastralArea: 'Liptovská Teplá',
  parcels: [{ register: 'C' as const, number: '501/4', areaM2: 612, kind: 'Zastavané plochy a nádvoria' }, { register: 'C' as const, number: '501/5', areaM2: 1200.5, kind: 'Záhrada' }],
  buildings: [{ supisne: '88', parcel: '501/4', description: 'rodinný dom' }],
  units: [{ entrance: '1', floor: '2', number: '7', commonShare: '5512/100000' }],
  ownerShare: '1/2', ownerCount: 1,
};

// Vymyslená rezervačná dohoda (expres, byt): tabuľka predávajúceho aj kupujúceho, tabuľka bytu s popisom vľavo a hodnotou vpravo, odseky s bodkami.
const doc = `<w:document xmlns:w="x"><w:body>
<w:tbl>${tr(tc(p(r('Budúci predávajúci: a manžel/ka')), 3))}${tr(tc(p(r('Meno a priezvisko: '))), tc(), tc())}${tr(tc(p(r('Trvalý pobyt: '))), tc(), tc())}${tr(tc(p(r('Mobil / mail:'))), tc(), tc())}${tr(tc(p(r('Rodné priezvisko:'))), tc(), tc())}</w:tbl>
<w:tbl>${tr(tc(p(r('Budúci kupujúci:')), 3))}${tr(tc(p(r('Meno a priezvisko: '))), tc(), tc())}</w:tbl>
${p(r('Sprostredkovateľ:  XYZ, '), r('s.r.o'), r('., so sídlom: ............. , adresa kancelárie: .....(ak je iná ako sídlo)..... , IČO: ............ , zastúpená: .......... , IBAN: .............. , e-mail: ............. , tel. č.: ...............'))}
${p(r('Budúci predávajúci je vlastníkom nehnuteľností zapísaných na LV č. ........ pre katastrálne územie ........... vedený Okresným úradom ......................, katastrálny odbor, a to: '))}
<w:tbl>${tr(tc(p(r('bytu číslo: '))), tc(), tc(p(r('o výmere bytu:'))), tc())}${tr(tc(p(r('nachádzajúci sa na:'))), tc(), tc(p(r('vo vchode číslo:'))), tc())}${tr(tc(p(r('v bytovom dome so súp.č.:'))), tc(), tc(p(r('v okrese:'))), tc())}</w:tbl>
<w:tbl>${tr(tc(p(r('spoluvlastníckeho podielu na pozemku, zapísanom na LV č. ....... pre katastrálne územie .......... , a to pozemku:')), 4))}${tr(tc(p(r('s parcelným č.:'))), tc(), tc(p(r('v podiele:'))), tc())}</w:tbl>
${p(r('Budúci predávajúci a budúci kupujúci sa zaväzujú, že najneskôr do ................. uzatvoria zmluvu o prevode vlastníctva bytu ...'))}
${p(r('Celková kúpna cena za nehnuteľnosti je ......................... ,- EUR (slovom: ......................................................... eur). '))}
${p(r('Prvú časť kúpnej ceny vo výške  ....................... ,- EUR (ďalej len „záloha“) sa uhradí na bankový účet č. IBAN: ............................ . '))}
${p(r('V ........................ dňa .........................'))}
</w:body></w:document>`;

const base = (over: Partial<ReservationData> = {}): ReservationData => ({
  model: 'express', kind: 'byt', broker: { ...DEFAULT_BROKER, ico: '50569104', iban: 'SK0000000000000000000000', street: 'K. Sidora 737/49', zip: '034 01', city: 'Ružomberok' },
  brokerRep: 'Peter Maklér', seller: { name: 'Mária Vzorová', address: 'Hlavná 1, Ružomberok', phone: '+421 900 000 000', email: 'maria@example.sk' },
  lv, mandate: { lvNo: null, parcelNo: null, areaM2: null }, price: 149900, deposit: 3000, deadline: '31. 5. 2027', signPlace: 'Ružomberku', signDate: '14. 12. 2026', ...over,
});

describe('čísla slovom', () => {
  it('tisíce a státisíce', () => {
    expect(eurWordsSk(3000)).toBe('tritisíc');
    expect(eurWordsSk(149900)).toBe('stoštyridsaťdeväťtisíc deväťsto');
    expect(eurWordsSk(2000)).toBe('dvetisíc');
    expect(eurWordsSk(22000)).toBe('dvadsaťdvetisíc');
    expect(eurWordsSk(12000)).toBe('dvanásťtisíc');
    expect(eurWordsSk(1000)).toBe('tisíc');
    expect(eurWordsSk(2_100_000)).toBe('dva milióny stotisíc');
    expect(eurWordsSk(5_000_000)).toBe('päť miliónov');
  });
  it('neceločíselné alebo mimo rozsahu → null', () => {
    expect(eurWordsSk(10.5)).toBeNull();
    expect(eurWordsSk(0)).toBeNull();
  });
});

describe('rezervačná dohoda', () => {
  const out = fillReservationXml(doc, base());
  const t = text(out.xml);
  it('predávajúci je klient, kupujúci ostane prázdny', () => {
    expect(t).toContain('Mária Vzorová');
    expect(t).toContain('Hlavná 1, Ružomberok');
    expect(t).toContain('+421 900 000 000 / maria@example.sk');
    // buyer table: meno sa nedoplní
    expect(out.xml.match(/Mária Vzorová/g)).toHaveLength(1);
  });
  it('rodné priezvisko a dátum narodenia sa nikdy nedoplnia', () => {
    expect(out.xml).not.toMatch(/Rodné priezvisko:<\/w:t><\/w:r><\/w:p><\/w:tc><w:tc[^>]*>(?:<w:tcPr>.*?<\/w:tcPr>)?<w:p><w:r>/);
  });
  it('hlavička sprostredkovateľa: Ján Sidor namiesto XYZ, s.r.o.', () => {
    expect(t).toContain('Sprostredkovateľ: Ján Sidor, so sídlom: K. Sidora 737/49, 034 01 Ružomberok');
    expect(t).not.toContain('XYZ');
    expect(t).toContain('IČO: 50 569 104');
    expect(t).toContain('zastúpený: Peter Maklér');
    expect(t).toContain('IBAN: SK00 0000 0000 0000 0000 0000');
    expect(t).toContain('034 01 Ružomberok, adresa kancelárie: Podhora 55, 034 01 Ružomberok, IČO');
  });
  it('LV, katastrálne územie, úrad', () => {
    expect(t).toContain('LV č. 2471 pre katastrálne územie Liptovská Teplá vedenom Okresným úradom Ružomberok');
  });
  it('byt: číslo, poschodie, súpisné, vchod, okres, parcela, podiel na spoločných častiach', () => {
    const rows = out.xml.split('</w:tr>').map((x) => x.slice(x.lastIndexOf('<w:tr>')));
    const cellsOf = (label: string) => text(rows.find((x) => x.includes(label))!);
    expect(cellsOf('bytu číslo')).toBe('bytu číslo: 7o výmere bytu:');
    expect(cellsOf('nachádzajúci sa na')).toBe('nachádzajúci sa na:2. poschodívo vchode číslo:1');
    expect(cellsOf('v bytovom dome')).toBe('v bytovom dome so súp.č.:88v okrese:Ružomberok');
    expect(cellsOf('s parcelným')).toBe('s parcelným č.:501/4v podiele:5512/100000');
    expect(t).toContain('zapísanom na LV č. 2471 pre katastrálne územie Liptovská Teplá');
  });
  it('cena, záloha, termín a podpis', () => {
    expect(t).toContain('Celková kúpna cena za nehnuteľnosti je 149 900,- EUR (slovom: stoštyridsaťdeväťtisíc deväťsto eur)');
    expect(t).toContain('výške 3 000,- EUR');
    expect(t).toContain('IBAN: SK00 0000 0000 0000 0000 0000. ');
    expect(t).toContain('najneskôr do 31. 5. 2027 uzatvoria');
    expect(t).toContain('V Ružomberku dňa 14. 12. 2026');
  });
  it('bez LV a ceny: ostanú bodky a upozornenia', () => {
    const o = fillReservationXml(doc, base({ lv: null, price: null, deposit: null, deadline: null }));
    expect(text(o.xml)).toContain('LV č. ........ pre katastrálne územie');
    expect(text(o.xml)).toContain('je ......................... ,- EUR');
    expect(o.warnings.join(' ')).toMatch(/nie je uložený LV/);
    expect(o.warnings.join(' ')).toMatch(/nie je cena/);
  });
  it('viac vlastníkov → upozornenie', () => {
    expect(fillReservationXml(doc, base({ lv: { ...lv, ownerCount: 3 } })).warnings.join(' ')).toMatch(/3 vlastníci/);
  });
  it('mená bez broker hlavičky sa nemenia', () => {
    const o = fillReservationXml(doc, base({ broker: undefined }));
    expect(text(o.xml)).toContain('XYZ, s.r.o., so sídlom: .............');
  });
});

describe('rezervácia: údaje vlastníkov z LV', () => {
  it('rodné priezvisko a spoluvlastník dostanú vlastnú tabuľku', () => {
    const d2 = doc.replace(`${tr(tc(p(r('Rodné priezvisko:'))), tc(), tc())}</w:tbl>`, `${tr(tc(p(r('Rodné priezvisko:'))), tc(), tc())}${tr(tc(p(r('Dátum nar.:'))), tc(), tc())}</w:tbl>`);
    const o = fillReservationXml(d2, base({
      seller: { name: 'Mária Vzorová', address: 'Hlavná 1, Ružomberok', birthDate: '2. 1. 1970', birthName: 'Rodná', phone: null, email: null },
      coSellers: [{ name: 'Ján Vzorový', address: 'Hlavná 1, Ružomberok', birthDate: '3. 4. 1971', phone: null, email: null }],
    }));
    const t = text(o.xml);
    expect(t).toContain('Rodná');
    expect(t).toContain('2. 1. 1970');
    expect(t).toContain('Ján Vzorový');
    expect(t).toContain('3. 4. 1971');
    expect(o.xml.match(/Budúci predávajúci/g)!.length).toBeGreaterThanOrEqual(1);
  });
  it('preberací protokol vypíše všetkých predávajúcich', () => {
    const h = `<w:document xmlns:w="x"><w:body>${p(r('Predávajúci: '))}</w:body></w:document>`;
    const o = fillHandoverXml(h, {
      ...base({ model: 'trojdohoda' }), seller: { name: 'Mária Vzorová', address: 'Hlavná 1' }, coSellers: [{ name: 'Ján Vzorový' }],
    } as never);
    expect(text(o.xml)).toContain('Mária Vzorová, Hlavná 1; Ján Vzorový');
  });
});

describe('trojdohoda: stavba, zastavaná plocha, register parcely', () => {
  const para = (t: string) => p(r(t));
  const d = `<w:document xmlns:w="x"><w:body>${para('rodinného domu – stavby so súpisným č. .........., na ul. ................., v ................, ktorý je postavený na pozemku s parc. číslom .........., v podiele 1/1')}${para('pozemku s par. č. .........., druh pozemku – Zastavané plochy a nádvoria, s výmerou .......... m2, parcela registra „C“ / „E“, v podiele 1/1,')}${para('pozemku s par. č. .........., druh pozemku – Záhrady, s výmerou .......... m2, parcela registra „C“ / „E“, v podiele 1/1.')}</w:body></w:document>`;
  it('dom: ulica, obec v 6. páde, pozemok pod stavbou aj záhrada, register', () => {
    const o = fillReservationXml(d, base({ model: 'trojdohoda', kind: 'dom', ws: { rooms: null, floor: null, street: 'Vzorová', number: '12' } }));
    const t = text(o.xml);
    expect(t).toContain('súpisným č. 88, na ul. Vzorová 12, v Liptovskej Teplej, ktorý je postavený na pozemku s parc. číslom 501/4');
    expect(t).toContain('par. č. 501/4, druh pozemku – zastavané plochy a nádvoria, s výmerou 612 m2, parcela registra „C“');
    expect(t).toContain('par. č. 501/5, druh pozemku – záhrada, s výmerou 1 200,5 m2, parcela registra „C“');
    expect(o.warnings.join(' ')).toMatch(/v Liptovskej Teplej/);
  });
  it('pozemok: parcely podľa poradia, druh sa prepíše skutočným', () => {
    const lv2 = { ...lv, buildings: [], units: [], parcels: [{ register: 'C' as const, number: '10/1', areaM2: 500, kind: 'Orná pôda' }, { register: 'E' as const, number: '20', areaM2: 1000, kind: 'Záhrada' }] };
    const o = fillReservationXml(d, base({ model: 'trojdohoda', kind: 'pozemok', lv: lv2 }));
    const t = text(o.xml);
    expect(t).toContain('par. č. 10/1, druh pozemku – orná pôda, s výmerou 500 m2, parcela registra „C“');
    expect(t).toContain('par. č. 20, druh pozemku – záhrada, s výmerou 1 000 m2, parcela registra „E“');
  });
});

describe('trojdohoda: hodnota hneď za popisom', () => {
  it('vloží hodnotu do textu s popisom, tabulátory ostanú', () => {
    const x = p('<w:r><w:t>Meno a priezvisko:Rodné priezvisko:</w:t></w:r>');
    const o = appendAfterLabel(x, /^Meno a priezvisko:/, 'Mária Vzorová');
    expect(o.done).toBe(true);
    expect(text(o.xml)).toBe('Meno a priezvisko: Mária Vzorová Rodné priezvisko:');
    expect(appendAfterLabel(x, /^E-mail:/, 'x').done).toBe(false);
  });
  it('predávajúci sa dopĺňa len v bloku predávajúceho', () => {
    const d = `<w:document xmlns:w="x"><w:body>${p(r('Budúci predávajúci '))}${p(r('Meno a priezvisko:'))}${p(r('Trvalý pobyt: '))}${p(r('Budúci kupujúci '))}${p(r('Meno a priezvisko:'))}${p(r('Sprostredkovateľ:  XYZ, s.r.o., so sídlom: ............. , adresa kancelárie: .....(ak je iná ako sídlo)..... , IČO: ............ , zastúpená: .......... , IBAN: .............. , e-mail: ............. , tel. č.: ..............'))}</w:body></w:document>`;
    const o = fillReservationXml(d, base({ model: 'trojdohoda', kind: 'dom' }));
    expect(o.xml.match(/Mária Vzorová/g)).toHaveLength(1);
    expect(text(o.xml)).toContain('Trvalý pobyt: Hlavná 1, Ružomberok');
  });
});

describe('rezervácia: vzorový opis bytu zo šablóny', () => {
  it('„2 izieb, kúpeľne…“ sa nahradí bodkami a vypíše upozornenie', () => {
    const x = `<w:document xmlns:w="x"><w:body>${p(r('byt pozostáva z:'))}${p(r('2 izieb, kúpeľne, kuchyne, WC, pivnice,...'))}</w:body></w:document>`;
    const o = fillReservationXml(x, base());
    expect(text(o.xml)).not.toContain('izieb');
    expect(text(o.xml)).toContain('byt pozostáva z:');
    expect(o.warnings.join(' ')).toMatch(/byt pozostáva z/);
  });
  it('počet izieb z pracovného listu sa doplní, zvyšok ostane bodkovaný', () => {
    const x = `<w:document xmlns:w="x"><w:body>${p(r('byt pozostáva z:'))}${p(r('2 izieb, kúpeľne, kuchyne, WC, pivnice,...'))}</w:body></w:document>`;
    const o = fillReservationXml(x, base({ ws: { rooms: '3', floor: null } }));
    expect(text(o.xml)).toContain('3 izby, ....');
    expect(text(o.xml)).not.toContain('kúpeľne');
  });
});

describe('preberací protokol', () => {
  const d = `<w:document xmlns:w="x"><w:body>${p('<w:r><w:t xml:space="preserve">Predávajúci: </w:t><w:tab/></w:r>')}${p(r('Kupujúci: '))}${p(r('Určenie preberanej nehnuteľnosti: '))}${p(r('V ....................., dňa ......................'))}</w:body></w:document>`;
  it('predávajúci, určenie nehnuteľnosti a podpis; kupujúci ostane', () => {
    const o = fillHandoverXml(d, { seller: { name: 'Mária Vzorová', address: 'Hlavná 1, Ružomberok', phone: null, email: null }, lv, kind: 'byt', mandate: { lvNo: null, parcelNo: null, areaM2: null }, address: null, signPlace: 'Ružomberku', signDate: '14. 12. 2026' });
    const t = text(o.xml);
    expect(t).toContain('Predávajúci: Mária Vzorová, Hlavná 1, Ružomberok');
    expect(t).toContain('Kupujúci: ');
    expect(t).toContain('byt č. 7, 2. poschodie, vchod 1, bytový dom súp. č. 88, parc. č. 501/4, Liptovská Teplá, okres Ružomberok, LV č. 2471');
    expect(t).toContain('V Ružomberku, dňa 14. 12. 2026');
  });
  it('popis dom a pozemok', () => {
    const m = { lvNo: null, parcelNo: null, areaM2: null };
    expect(describeProperty({ lv, kind: 'dom', mandate: m, address: null })).toContain('rodinný dom súp. č. 88, na parc. č. 501/4, pozemok parc. č. 501/5');
    expect(describeProperty({ lv, kind: 'pozemok', mandate: m, address: null })).toContain('pozemky parc. č. 501/4, 501/5');
    expect(describeProperty({ lv: null, kind: null, mandate: m, address: null })).toBeNull();
  });
  it('byt bez čísla bytu na LV: aspoň bytový dom a upozornenie', () => {
    const m = { lvNo: null, parcelNo: null, areaM2: null };
    const noUnit = { ...lv, units: [] };
    expect(describeProperty({ lv: noUnit, kind: 'byt', mandate: m, address: null })).toContain('byt v bytovom dome súp. č. 88 parc. č. 501/4');
    const o = fillHandoverXml(d, { seller: { name: 'Mária Vzorová', address: null, phone: null, email: null }, lv: noUnit, kind: 'byt', mandate: m, address: null, signPlace: null, signDate: null } as never);
    expect(o.warnings.join(' ')).toMatch(/číslo bytu/);
  });
});

describe('kódy šablón', () => {
  it('typ náboru → druh a kód', () => {
    expect(propertyKind('byty')).toBe('byt');
    expect(propertyKind('komercnepriestory')).toBeNull();
    expect(reservationTemplateCode('express', 'dom')).toBe('express-dohoda-dom');
    expect(reservationTemplateCode('trojdohoda', 'stavba')).toBe('trojdohoda-stavba');
  });
});

const part = (over: Partial<LvData>): LvData => ({
  lvNo: null, district: null, municipality: null, cadastralArea: null, parcels: [], buildings: [], units: [], owners: [], encumbrances: [], hasPlomba: false, warnings: [], ...over,
});

describe('LV rozdelený do viacerých súborov', () => {
  const a = part({ lvNo: '2471', district: 'Ružomberok', municipality: 'LIPTOVSKÁ TEPLÁ', cadastralArea: 'Liptovská Teplá', parcels: [lv.parcels[0]!], buildings: lv.buildings });
  const b = part({ lvNo: '2471', parcels: [lv.parcels[0]!, lv.parcels[1]!], owners: [{ order: 1, name: 'Mária Vzorová', detail: '', share: '1/1', birthDate: null }], encumbrances: ['Záložné právo'] });
  it('spojí údaje bez duplicít a prepočíta upozornenia', () => {
    const m = mergeLv([a, b], ['a.pdf', 'b.pdf']);
    expect(m.lvNo).toBe('2471');
    expect(m.cadastralArea).toBe('Liptovská Teplá');
    expect(m.parcels.map((x) => x.number)).toEqual(['501/4', '501/5']);
    expect(m.owners).toHaveLength(1);
    expect(m.warnings.join(' ')).not.toMatch(/Nenašli sme vlastníkov/);
    expect(m.warnings.join(' ')).toMatch(/ťarchy \(1\)/);
  });
  it('jeden súbor sa vráti nezmenený', () => {
    expect(mergeLv([a])).toBe(a);
  });
  it('rôzne čísla LV → upozornenie, použije sa prvé', () => {
    const m = mergeLv([a, part({ lvNo: '999', parcels: [lv.parcels[1]!] })]);
    expect(m.lvNo).toBe('2471');
    expect(m.warnings.join(' ')).toMatch(/rôznych listov vlastníctva: č. 2471 .*č. 999/);
  });
  it('sken v jednom súbore sa pripíše s názvom súboru', () => {
    const scan = parseLvText('  ');
    const m = mergeLv([scan, b], ['sken.pdf', 'b.pdf']);
    expect(m.warnings[0]).toMatch(/^sken\.pdf: Súbor neobsahuje/);
    expect(m.owners).toHaveLength(1);
  });
  it('ukladá sa len podiel a počet vlastníkov, nie mená', () => {
    const m = mergeLv([a, b]);
    const stored = toStoredLv(m, 0);
    expect(stored.ownerShare).toBe('1/1');
    expect(stored.ownerCount).toBe(1);
    expect(JSON.stringify(stored)).not.toContain('Vzorová');
    expect(parseStoredLv(JSON.stringify(stored))?.ownerShare).toBe('1/1');
    expect(parseStoredLv({ ...stored, ownerShare: 'Mária' })).toBeNull();
    expect(toStoredLv(m)).not.toHaveProperty('ownerShare');
  });
});

// Skutočné šablóny z knižnice (len ak sú k dispozícii, napr. na stroji vlastníka): vyplnený dokument sa musí dať znova otvoriť a neobsahovať XYZ.
const SABLONY = '/mnt/project-files/rozia/sablony-import/Rezervácia nehnuteľnosti/';
describe.skipIf(!existsSync(SABLONY))('skutočné šablóny rezervácie', () => {
  const files: [string, 'express' | 'trojdohoda', 'byt' | 'dom' | 'pozemok' | 'stavba'][] = [
    ['Rezervacna-dohoda-byt-express_v2.3.docx', 'express', 'byt'], ['Rezervacna-dohoda-dom-express_v2.3.docx', 'express', 'dom'], ['Rezervacna-dohoda-pozemok-express_v2.3.docx', 'express', 'pozemok'],
    ['rezervacna_trojdohoda_byt_v2.5.docx', 'trojdohoda', 'byt'], ['rezervacna_trojdohoda_dom_v2.5.docx', 'trojdohoda', 'dom'],
    ['rezervacna_trojdohoda_pozemok_v2.5.docx', 'trojdohoda', 'pozemok'], ['rezervacna_trojdohoda_stavba_v2.5.docx', 'trojdohoda', 'stavba'],
  ];
  it.each(files)('%s', (f, model, kind) => {
    const res = fillReservationDocx(new Uint8Array(readFileSync(SABLONY + f)), base({ model, kind }));
    const x = strFromU8(unzipSync(res.bytes)['word/document.xml']!);
    expect(x).not.toContain('XYZ');
    expect(text(x)).toContain('Mária Vzorová');
    expect(text(x)).toContain('2471');
    expect(text(x)).toContain('149 900');
  });
});

describe('rezervácia: veta o vlastníctve a podiele', () => {
  const runs = (a: string) => `<w:p>${r('Budúci ')}${r('predávajúci')}${r(' ')}${r(a)}${r('/podielovým spoluvlastníkom, každý v\u00a0podiele ½/')}${r(' nehnuteľností')}</w:p>`;
  it('jediný vlastník: nehodiaca sa časť preč', () => {
    const o = resolveOwnership(runs('je vlastníkom '), 1, '1/1');
    expect(o.done).toBe(true);
    expect(text(o.xml)).toBe('Budúci predávajúci je vlastníkom nehnuteľností');
  });
  it('rovnaké podiely: podielový spoluvlastník s podielom z LV', () => {
    const o = resolveOwnership(runs('je vlastníkom'), 3, '1/3');
    expect(text(o.xml)).toBe('Budúci predávajúci sú podielovými spoluvlastníkmi, každý v podiele 1/3, nehnuteľností');
  });
  it('rôzne podiely alebo neznámy počet: nechá sa na ručnú úpravu', () => {
    expect(resolveOwnership(runs('je vlastníkom'), 2, '3/4').done).toBe(false);
    expect(resolveOwnership(runs('je vlastníkom'), null, null).done).toBe(false);
  });
  it('fillReservationXml: dom s jedným vlastníkom bez upozornenia na prečiarknutie', () => {
    const d = `<w:document xmlns:w="x"><w:body>${runs('je vlastníkom ').replace('</w:p>', `${r(' evidovaných Okresným úradom ...................., katastrálny odbor, pre okres: ........, obec ........')}</w:p>`)}</w:body></w:document>`;
    const o = fillReservationXml(d, base({ model: 'express', kind: 'dom', lv: { ...lv, ownerShare: '1/1', ownerCount: 1 } }));
    expect(text(o.xml)).not.toContain('½');
    expect(o.warnings.join(' ')).not.toMatch(/prečiarknite text o podielovom/);
  });
  it('pozemok pod stavbou nie je na LV: číslo parcely zo stavby sa aj tak doplní', () => {
    const d = `<w:document xmlns:w="x"><w:body>${p(r('pozemku s par. č. .........., druh pozemku – Zastavané plochy a nádvoria, s výmerou .......... m2, parcela registra „C“ / „E“, v podiele 1/1, t.j. vcelku,'))}</w:body></w:document>`;
    const o = fillReservationXml(d, base({ model: 'trojdohoda', kind: 'dom', lv: { ...lv, parcels: [] } }));
    expect(text(o.xml)).toContain('par. č. 501/4, druh pozemku – Zastavané plochy a nádvoria, s výmerou .......... m2');
  });
});

// Pozemok pod stavbou nie je na LV (len číslo parcely zo stavby): trojdohoda ho musí uviesť rovnako ako expres.
describe.skipIf(!existsSync(SABLONY))('skutočné šablóny: parcela pod stavbou mimo LV', () => {
  const lvNoLand = { ...lv, parcels: [] as typeof lv.parcels };
  it.each([['byt'], ['dom'], ['stavba']] as const)('trojdohoda %s: číslo parcely 501/4 je v dohode', (kind) => {
    const res = fillReservationDocx(new Uint8Array(readFileSync(`${SABLONY}rezervacna_trojdohoda_${kind}_v2.5.docx`)), base({ model: 'trojdohoda', kind, lv: lvNoLand }));
    expect(text(strFromU8(unzipSync(res.bytes)['word/document.xml']!))).toContain('501/4');
  });
});

describe('rezervácia: prázdne bloky a bunky s medzerami', () => {
  const blk = (head: string) => `<w:tbl>${tr(tc(p(r(head)), 4))}${tr(tc(p(r('s parcelným číslom:'))), tc(), tc(p(r('v podiele:'))), tc())}</w:tbl>`;
  const parcelDoc = `<w:document xmlns:w="x"><w:body>${blk('POZEMKU')}${p(r('ako aj'))}${blk('POZEMKU')}${p(r('Ostatné informácie podľa priloženého LV.'))}</w:body></w:document>`;
  const oneParcel = { ...lv, parcels: [lv.parcels[0]!], buildings: [] as typeof lv.buildings, units: [] as typeof lv.units };

  it('pozemok: nevyužitý druhý blok sa vynechá aj s „ako aj“ a vypíše sa upozornenie', () => {
    const o = fillReservationXml(parcelDoc, base({ kind: 'pozemok', lv: oneParcel }));
    expect((o.xml.match(/<w:tbl>/g) ?? []).length).toBe(1);
    expect(text(o.xml)).not.toContain('ako aj');
    expect(text(o.xml)).toContain('501/4');
    expect(text(o.xml)).toContain('Ostatné informácie');
    expect(o.warnings.join(' ')).toMatch(/vynechali/);
  });
  it('dom: pozemok pod stavbou z LV ide do prvého bloku „Pozemku“, prázdny druhý blok preč', () => {
    const o = fillReservationXml(parcelDoc, base({ kind: 'dom', lv: { ...lv, parcels: [{ ...lv.parcels[0]!, number: '999/9' }], buildings: [{ supisne: '88', parcel: '999/9', description: 'rodinný dom' }] } }));
    expect((o.xml.match(/<w:tbl>/g) ?? []).length).toBe(1);
    expect(text(o.xml)).toContain('999/9');
    expect(o.warnings.join(' ')).toMatch(/nevyužitý blok/);
  });
  it('dom bez parciel na LV: bloky pozemku preč, upozornenie', () => {
    const o = fillReservationXml(parcelDoc, base({ kind: 'dom', lv: { ...lv, parcels: [], buildings: [{ supisne: '88', parcel: '999/9', description: 'rodinný dom' }] } }));
    expect((o.xml.match(/<w:tbl>/g) ?? []).length).toBe(0);
    expect(text(o.xml)).not.toContain('ako aj');
    expect(o.warnings.join(' ')).toMatch(/pozemok pod stavbou/);
  });
  it('bez LV ostanú bloky na ručné doplnenie', () => {
    const o = fillReservationXml(parcelDoc, base({ kind: 'pozemok', lv: null }));
    expect((o.xml.match(/<w:tbl>/g) ?? []).length).toBe(2);
    expect(text(o.xml)).toContain('ako aj');
  });
  it('byt: parcela pod domom, ktorá nie je na LV, sa doplní aspoň číslom', () => {
    const o = fillReservationXml(parcelDoc, base({ kind: 'byt', lv: { ...lv, parcels: [] } }));
    expect(text(o.xml)).toContain('501/4');
  });
  it('bunka len s medzerami sa vyplní (ulica)', () => {
    const d = `<w:document xmlns:w="x"><w:body><w:tbl>${tr(tc(p(r('na ulici:  '))), tc(p(r('         '))), tc(p(r('vo vchode číslo: '))), tc())}</w:tbl></w:body></w:document>`;
    const o = fillReservationXml(d, base({ kind: 'byt', ws: { rooms: null, floor: null, street: 'Hlavná', number: '5' } }));
    expect(text(o.xml)).toContain('Hlavná 5');
    expect(text(o.xml)).toContain('1');
  });
});
