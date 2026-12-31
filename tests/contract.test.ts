import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import {
  DEFAULT_BROKER, TemplateError, contractKind, skDate, contractTemplateCode, fillContractDocx, fillContractXml, skBirthDate, fillParagraphXml, formatNumber, numberToWordsSk,
  type ContractData,
} from '../lib/crm/contract';
import { toStoredLv, parseLvText } from '../lib/crm/lv';
import { parseStoredLv } from '../lib/crm/lv-stored';
import { readFileSync } from 'node:fs';

// Vymyslená šablóna v štruktúre ako Word: text rozdelený do viacerých behov, bodky cez hranicu behov, tabuľka záujemcu.
const r = (t: string, b = false) => `<w:r>${b ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${t}</w:t></w:r>`;
const p = (...runs: string[]) => `<w:p><w:pPr><w:jc w:val="both"/></w:pPr>${runs.join('')}</w:p>`;
const cell = (inner: string) => `<w:tc><w:tcPr/>${inner}</w:tc>`;
const row = (label: string, value = '<w:p/>') => `<w:tr>${cell(p(r(label)))}${cell(value)}</w:tr>`;
const agentTable = `<w:tbl>${row('názov spoločnosti:', p(r('Firma, s.r.o.')))}${row('tel.:', p(r('0900111222')))}${row('e-mail:', p(r('firma@example.sk')))}</w:tbl>`;
const clientTable = (name = '<w:p/>') =>
  `<w:tbl>${row('meno a priezvisko:', name)}${row('trvale bytom:', '<w:p><w:pPr/></w:p>')}${row('dátum nar.:')}${row('tel.:')}${row('e-mail:')}</w:tbl>`;

function doc(client = clientTable(), sign = p(r('V ......'), r('............ dňa ....................'))) {
  return `<?xml version="1.0"?><w:document xmlns:w="x"><w:body>
${p(r('Sprostredkovateľom:'))}${agentTable}${p(r('Záujemcom:'))}${client}
${p(r('Záujemca je vlastníkom nasledovnej nehnuteľnosti:'))}
${p(r('bytu č. ...', true), r('...... na .......... poschodí bytového domu so súp. č. ......... na ulici ......., číslo vchodu ... v (obci/meste) ......, v mestskej časti ...., v okrese ...... v katastrálnom území ......, pozemku s par. č. ......, v podiele ...../......, tak ako je zapísané na LV č. ...... vedený Okresným úradom ......, katastrálny odbor.'))}
${p()}${p(r('alebo'))}${p()}
${p(r('rodinného domu – stavby so súpisným č. ......, na ul. ...... č. ..., v ......, ktorý je postavený na pozemku s parc. č. ...... a zároveň pozemku s parc. č. ...... o výmere ...... m2 a pozemku s parc. č. ...... o výmere ...... m2, v katastrálnom území ......, obci/meste ......, v mestskej časti ...... v okrese ......, tak ako je zapísané na LV č. ......, vedený Okresným úradom ......, katastrálny odbor.'))}
${p(r('alebo'))}
${p(r('pozemku s parcelným číslom: ...... o výmere ...... m2, druh pozemku ......, ktorý sa nachádza v katastrálnom území ......, obci/meste ......, v mestskej časti ...... v okrese ......, tak ako je zapísané na LV č. ......, vedený Okresným úradom ......, katastrálny odbor.'))}
${p(r('Článok II.'))}
${p(r('Strany sa dohodli, že Sprostredkovateľ bude Nehnuteľnosť ponúkať za Záujemcom požadovanú cenu vo výške ............ EUR.'))}
${p(r('Strany sa dohodli, že výška sprostredkovateľskej provízie je ........ EUR (slovom: ...... eur) / ......% (slovom: ...... percent) z ceny.'))}
${p(r('Strany sa dohodli, že túto Dohodu uzatvárajú na dobu určitú do ............... . '))}
${sign}
${p(r('......................................................'))}
<w:sectPr/></w:body></w:document>`;
}

const lv = {
  lvNo: '2471', district: 'Ružomberok', municipality: 'LIPTOVSKÁ TEPLÁ', cadastralArea: 'Liptovská Teplá',
  parcels: [{ register: 'C' as const, number: '501/4', areaM2: 612, kind: 'Zastavaná plocha a nádvorie' }, { register: 'C' as const, number: '501/5', areaM2: 1200.5, kind: 'Záhrada' }],
  buildings: [{ supisne: '88', parcel: '501/4', description: 'rodinný dom' }],
  units: [{ entrance: '1', floor: '2', number: '7', commonShare: '5512/100000' }],
};

const base = (over: Partial<ContractData> = {}): ContractData => ({
  variant: { transaction: 'predaj', place: 'mimo-priestorov', exclusive: true },
  kind: 'byt',
  client: { name: 'Mária Vzorová & syn', address: 'Hlavná 1, Liptovská Teplá', phone: '+421 900 000 000', email: 'maria@example.sk' },
  lv, mandate: { lvNo: null, parcelNo: null, areaM2: null },
  askingPrice: 149900, commissionPct: 3.5, validUntil: '31. 5. 2027', signPlace: 'Ružomberku', signDate: '4. 12. 2026',
  ...over,
});
const rowOf = (xml: string, label: string) => xml.split('</w:tr>').find((s) => s.includes(label))!;
const text = (xml: string) => [...xml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('');

describe('pomocné', () => {
  it('čísla a slová', () => {
    expect(formatNumber(149900)).toBe('149 900');
    expect(formatNumber(3.5)).toBe('3,5');
    expect(formatNumber(1200.25)).toBe('1 200,25');
    expect(numberToWordsSk(3)).toBe('tri');
    expect(numberToWordsSk(3.5)).toBe('tri celé päť');
    expect(numberToWordsSk(2.25)).toBe('dva celé dvadsaťpäť');
    expect(numberToWordsSk(21)).toBe('dvadsaťjeden');
    expect(numberToWordsSk(100)).toBe('sto');
    expect(numberToWordsSk(345)).toBe('tristoštyridsaťpäť');
    expect(() => numberToWordsSk(1000)).toThrow();
  });
  it('dátum z formulára', () => {
    expect(skDate('2027-05-31')).toBe('31. 5. 2027');
    expect(skDate('2027-02-30')).toBeNull();
    expect(skDate('31.5.2027')).toBeNull();
    expect(skDate(null)).toBeNull();
  });
  it('kód šablóny a druh', () => {
    expect(contractTemplateCode({ transaction: 'predaj', place: 'mimo-priestorov', exclusive: true })).toBe('zmluva-o-sprostredkovani-predaja-mimo-priestorov-exkluzivna');
    expect(contractTemplateCode({ transaction: 'prenajom', place: 'v-priestoroch', exclusive: false })).toBe('zmluva-o-sprostredkovani-prenajmu-v-priestoroch-neexkluzivna');
    expect(contractKind('byty')).toBe('byt');
    expect(contractKind('chaty')).toBe('dom');
    expect(contractKind('pozemky')).toBe('pozemok');
    expect(contractKind('komercnepriestory')).toBeNull();
  });
  it('odsek: bodky cez hranicu behov, formát behov ostane, null nechá bodky', () => {
    const x = p(r('A ...', true), r('... B ...... C'));
    const out = fillParagraphXml(x, ['1', null]);
    expect(out.count).toBe(1);
    expect(text(out.xml)).toBe('A 1 B ...... C');
    expect(out.xml).toContain('<w:b/>');
    expect(fillParagraphXml(p(r('bez medzier')), ['x']).count).toBe(0);
  });
});

describe('vyplnenie zmluvy', () => {
  it('byt: záujemca, opis z LV, cena, provízia, doba a podpis; ostatné varianty preč', () => {
    const { xml, filled, warnings } = fillContractXml(doc(), base());
    const t = text(xml);
    expect(t).toContain('Mária Vzorová &amp; syn');
    expect(t).toContain('Hlavná 1, Liptovská Teplá');
    expect(t).toContain('+421 900 000 000');
    expect(t).toContain('maria@example.sk');
    expect(t).toContain('bytu č. 7 na 2. poschodí bytového domu so súp. č. 88 na ulici ......., číslo vchodu 1 v obci Liptovská Teplá, v okrese Ružomberok v katastrálnom území Liptovská Teplá, pozemku s par. č. 501/4, v podiele 5512/100000, tak ako je zapísané na LV č. 2471 vedenom Okresným úradom Ružomberok');
    expect(t).not.toContain('rodinného domu');
    expect(t).not.toContain('pozemku s parcelným');
    expect(t).not.toMatch(/alebo/);
    expect(t).toContain('cenu vo výške 149 900 EUR');
    expect(t).toContain('provízie je 3,5% (slovom: tri celé päť percenta) z ceny');
    expect(t).not.toContain('pozn.');
    expect(t).toContain('na dobu určitú do 31. 5. 2027.');
    expect(t).toContain('V Ružomberku dňa 4. 12. 2026');
    expect(t).toContain('......................................................'); // podpisové riadky ostanú
    expect(t).toContain('Firma, s.r.o.'); // sprostredkovateľ bez zmeny
    expect(t).toContain('0900111222');
    expect(filled).toEqual(expect.arrayContaining(['meno záujemcu', 'opis bytu', 'cena', 'provízia v %', 'doba platnosti', 'miesto a dátum podpisu']));
    expect(warnings.some((w) => w.includes('jeden spôsob'))).toBe(false);
    expect(xml).toContain('<w:sectPr/>');
  });

  it('dátum narodenia sa nikdy nevyplní', () => {
    const { xml } = fillContractXml(doc(), base());
    const birthRow = rowOf(xml, 'dátum nar.:');
    expect(text(birthRow)).toBe('dátum nar.:');
  });

  it('ulica, číslo a poschodie z pracovného listu sa doplnia', () => {
    const d = base({ kind: 'dom', ws: { street: 'Vzorová', number: '12', floor: null } });
    expect(text(fillContractXml(doc(), d).xml)).toContain('na ul. Vzorová č. 12, v Liptovskej Teplej');
    const b = base({ kind: 'byt', lv: { ...lv, units: [{ entrance: '1', floor: null as never, number: '7', commonShare: '5512/100000' }] }, ws: { street: 'Vzorová', number: '12', floor: '3' } });
    const t = text(fillContractXml(doc(), b).xml);
    expect(t).toContain('na 3. poschodí');
    expect(t).toContain('na ulici Vzorová 12,');
  });
  it('dom: parcely okrem zastavanej, obec v 6. páde nechá na ručné doplnenie', () => {
    const t = text(fillContractXml(doc(), base({ kind: 'dom' })).xml);
    expect(t).toContain('rodinného domu – stavby so súpisným č. 88, na ul. ...... č. ..., v Liptovskej Teplej, ktorý je postavený na pozemku s parc. č. 501/4 a zároveň pozemku s parc. č. 501/5 o výmere 1 200,5 m2, v katastrálnom území');
    expect(t).not.toContain('a pozemku s parc. č. ......');
    expect(t).not.toContain('bytu č.');
  });

  it('pozemok: všetky parcely, výmery a druhy', () => {
    const t = text(fillContractXml(doc(), base({ kind: 'pozemok' })).xml);
    expect(t).toContain('pozemkov s parcelnými číslami: 501/4 a 501/5 o výmere 612 m2 a 1 200,5 m2, druhy pozemkov zastavaná plocha a nádvorie, záhrada, ktoré sa nachádzajú');
  });

  it('bez LV použije údaje z karty náboru, neznáme ostane bodkované', () => {
    const t = text(fillContractXml(doc(), base({ lv: null, mandate: { lvNo: '99', parcelNo: '12/3', areaM2: null } })).xml);
    expect(t).toContain('bytu č. ......... na .......... poschodí');
    expect(t).toContain('pozemku s par. č. 12/3');
    expect(t).toContain('LV č. 99');
  });

  it('neznámy typ nechá všetky varianty a upozorní', () => {
    const r1 = fillContractXml(doc(), base({ kind: null }));
    expect(text(r1.xml)).toContain('rodinného domu');
    expect(r1.warnings.join(' ')).toContain('článku I');
  });

  it('prenájom: nájomné áno, provízia v % nie', () => {
    const t = text(fillContractXml(doc(), base({ variant: { transaction: 'prenajom', place: 'v-priestoroch', exclusive: false }, askingPrice: 650 })).xml);
    expect(t).toContain('vo výške 650 EUR');
    expect(t).toContain('/ ......% (slovom');
  });

  it('bez miesta podpisu vyplní len dátum, chýbajúci kontakt ostane prázdny', () => {
    const xml = fillContractXml(doc(), base({ signPlace: null, client: { name: 'Peter Test', address: null, phone: null, email: null } })).xml;
    expect(text(xml)).toContain('dňa 4. 12. 2026');
    expect(text(xml)).toMatch(/^.*V \.{3,}/s);
    expect(text(rowOf(xml, 'trvale bytom:'))).toBe('trvale bytom:');
  });

  it('šablóna s údajmi iného záujemcu sa odmietne', () => {
    expect(() => fillContractXml(doc(clientTable(p(r('Cudzí Klient')))), base())).toThrow(TemplateError);
    expect(() => fillContractXml(doc(clientTable() + clientTable()), base())).toThrow(TemplateError);
  });

  it('docx: vyplní document.xml, ostatné časti ostanú rovnaké', () => {
    const styles = strToU8('<styles/>');
    const zip = zipSync({ '[Content_Types].xml': strToU8('<Types/>'), 'word/document.xml': strToU8(doc()), 'word/styles.xml': styles });
    const out = fillContractDocx(zip, base());
    const files = unzipSync(out.bytes);
    expect(strFromU8(files['word/styles.xml']!)).toBe('<styles/>');
    expect(strFromU8(files['word/document.xml']!)).toContain('Mária Vzorová');
    expect(() => fillContractDocx(strToU8('nie je zip'), base())).toThrow(TemplateError);
  });
});

describe('LV uložené k náboru', () => {
  it('bez vlastníkov a tiarch, overenie tvaru', () => {
    const parsed = parseLvText(readFileSync('tests/fixtures/lv-byt.txt', 'utf8'));
    const stored = toStoredLv(parsed);
    expect(Object.keys(stored)).not.toContain('owners');
    expect(Array.isArray(stored.encumbrances)).toBe(true);
    expect(parseStoredLv(JSON.stringify(stored))).toEqual(stored);
    expect(parseStoredLv({ ...stored, owners: [] })).toBeNull();
    expect(parseStoredLv('{zlý json')).toBeNull();
    expect(parseStoredLv('x'.repeat(20_000))).toBeNull();
  });
});

describe('hlavička: sprostredkovateľ', () => {
  const brokerTable = `<w:tbl>${row('názov spoločnosti:')}${row('sídlo/miesto podnikania:')}${row('adresa kancelárie:', p(r('ak je iná ako sídlo')))}${row('IČO:')}${row('tel.:')}${row('e-mail:')}${row('IBAN:')}${row('spoločnosť zastupuje:')}</w:tbl>`;
  const xml = `<w:document><w:body>${p(r('Sprostredkovateľom:'))}${brokerTable}${p(r('Záujemcom:'))}${clientTable()}</w:body></w:document>`;
  const base = { variant: { transaction: 'predaj', place: 'v-priestoroch', exclusive: true }, kind: null, client: { name: 'Jana Nováková', address: null, phone: null, email: null }, lv: null, mandate: { lvNo: null, parcelNo: null, areaM2: null }, askingPrice: null, commissionPct: null, validUntil: null, signPlace: null, signDate: null } as ContractData;

  it('predvolene Ján Sidor, neznáme údaje bodkované a varovanie', () => {
    const res = fillContractXml(xml, { ...base, broker: DEFAULT_BROKER });
    expect(res.xml).toContain('Ján Sidor');
    expect(res.xml).toContain('Jana Nováková');
    expect(res.warnings.join(' ')).toMatch(/chýbajú údaje sprostredkovateľa: sídlo, IČO, telefón, e-mail, IBAN/);
  });

  it('vyplní údaje vystavovateľa a neprepíše záujemcu', () => {
    const res = fillContractXml(xml, { ...base, broker: { ...DEFAULT_BROKER, ico: '12345678', street: 'Hlavná 1', zip: '03401', city: 'Ružomberok', email: 'js@example.sk', iban: 'SK3112000000198742637541', phone: '+421900111222' } });
    for (const t of ['12 345 678', 'Hlavná 1, 03401 Ružomberok', 'js@example.sk', 'SK31 1200 0000 1987 4263 7541', '+421900111222']) expect(res.xml).toContain(t);
    expect(res.warnings.join(' ')).not.toMatch(/sprostredkovateľa/);
  });

  it('zápis v registri sa pripojí k menu', () => {
    const res = fillContractXml(xml, { ...base, broker: { ...DEFAULT_BROKER, registerNote: 'zapísaný v živnostenskom registri Okresného úradu Ružomberok, č. 570-14641' } });
    expect(res.xml).toContain('Ján Sidor, zapísaný v živnostenskom registri Okresného úradu Ružomberok, č. 570-14641');
  });

  it('predvyplnené staré s.r.o. v šablóne sa prepíše vystavovateľom', () => {
    const pre = (label: string, v: string) => row(label, p(r(v)));
    const table = `<w:tbl>${pre('názov spoločnosti:', 'NAjBývanie, s.r.o. ')}${pre('sídlo/miesto podnikania:', 'Družstevná 345, Likavka')}${pre('IČO:', '52027775')}${pre('tel.:', '0908920680')}${pre('e-mail:', 'stary@example.sk')}${pre('IBAN:', 'SK65 8330 0000 0026 0202 1692')}${pre('spoločnosť zastupuje:', 'Ján Černák')}</w:tbl>`;
    const x = `<w:document><w:body>${p(r('Sprostredkovateľom:'))}${table}${p(r('Záujemcom:'))}${clientTable()}</w:body></w:document>`;
    const res = fillContractXml(x, { ...base, broker: { ...DEFAULT_BROKER, ico: '50569104', street: 'K. Sidora 737/49', zip: '03401', city: 'Ružomberok', iban: 'SK3112000000198742637541' } });
    for (const t of ['Ján Sidor', '50 569 104', 'K. Sidora 737/49, 03401 Ružomberok', 'SK31 1200 0000 1987 4263 7541']) expect(res.xml).toContain(t);
    for (const t of ['NAjBývanie', '52027775', '0908920680', 'stary@example.sk', 'Ján Černák', 'Likavka']) expect(res.xml).not.toContain(t);
  });

  it('viac vlastníkov: prázdne tabuľky a podpisy pre spoluvlastníkov', () => {
    const cell3 = (t: string) => `<w:tc>${p(r(t))}</w:tc>`;
    const sign = `<w:tbl><w:tr>${cell3('...')}${cell3('')}${cell3('...')}</w:tr><w:tr>${cell3('Sprostredkovateľ')}${cell3('')}${cell3('Záujemca')}</w:tr></w:tbl>`;
    const x = `<w:document><w:body>${p(r('Záujemcom:'))}${clientTable()}${sign}</w:body></w:document>`;
    const lv = { lvNo: '1', district: null, municipality: null, cadastralArea: null, parcels: [], buildings: [], units: [], ownerShare: '1/2', ownerCount: 2 };
    const res = fillContractXml(x, { ...base, lv });
    expect(res.xml.match(/meno a.priezvisko:/gi)).toHaveLength(2);
    expect(res.xml).toContain('Ďalší spoluvlastník č. 2');
    expect(res.xml).toContain('Záujemca (spoluvlastník č. 2)');
    expect(res.warnings.join(' ')).toMatch(/2 vlastníci/);
    expect(fillContractXml(x, { ...base, lv: { ...lv, ownerCount: 1 } }).xml).not.toContain('spoluvlastník');
  });

  it('dátum narodenia klienta a údaje spoluvlastníkov z LV sa doplnia', () => {
    const cell3 = (t: string) => `<w:tc>${p(r(t))}</w:tc>`;
    const sign = `<w:tbl><w:tr>${cell3('...')}${cell3('')}${cell3('...')}</w:tr><w:tr>${cell3('Sprostredkovateľ')}${cell3('')}${cell3('Záujemca')}</w:tr></w:tbl>`;
    const x = `<w:document><w:body>${p(r('Záujemcom:'))}${clientTable()}${sign}</w:body></w:document>`;
    const lv = { lvNo: '1', district: null, municipality: null, cadastralArea: null, parcels: [], buildings: [], units: [], ownerShare: '1/2', ownerCount: 2 };
    const res = fillContractXml(x, {
      ...base, lv, client: { name: 'Vzorová Eva', address: 'Hlavná 1, 034 01 Ružomberok', phone: null, email: null, birthDate: skBirthDate('1970-01-02') },
      coOwners: [{ name: 'Vzorový Jozef', address: 'Hlavná 1, 034 01 Ružomberok', birthDate: '1968-12-31' }],
    });
    for (const t of ['2. 1. 1970', 'Vzorový Jozef', '31. 12. 1968', 'Záujemca (Vzorový Jozef)', 'Ďalší spoluvlastník č. 2:']) expect(res.xml).toContain(t);
    expect(res.xml).not.toContain('údaje doplňte ručne');
    expect(res.warnings.join(' ')).toMatch(/Údaje spoluvlastníkov sú z LV/);
    expect(skBirthDate('1970-13-01')).toBe('1. 13. 1970');
    expect(skBirthDate(null)).toBeNull();
  });

  it('vlastníci nie sú uložení: upozornenie odkáže na „Doplniť vlastníkov z LV“', () => {
    const x = `<w:document><w:body>${p(r('Záujemcom:'))}${clientTable()}</w:body></w:document>`;
    const lv = { lvNo: '1', district: null, municipality: null, cadastralArea: null, parcels: [], buildings: [], units: [], ownerShare: '3/4', ownerCount: 2 };
    const res = fillContractXml(x, { ...base, lv });
    expect(res.xml).toContain('údaje doplňte ručne');
    expect(res.warnings.join(' ')).toMatch(/Doplniť vlastníkov z LV/);
  });

  it('bez broker sa tabuľka nemení', () => {
    expect(fillContractXml(xml, base).xml).not.toContain('Ján Sidor');
  });
});
