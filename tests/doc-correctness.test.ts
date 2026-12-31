import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { strFromU8, unzipSync } from 'fflate';
import { clearFilledHighlights, commonFixes, fillContractDocx, fillContractXml, percentWordsSk, fillParagraphXml, floorOf, polishParagraphs, titleCase, type ContractBroker, type ContractData } from '../lib/crm/contract';
import { describeProperty, fillHandoverXml, fillReservationDocx, fillReservationXml, type Party, type ReservationData } from '../lib/crm/reservation';
import { isTown, signPlaceSk } from '../lib/crm/sk-locative';
import type { StoredLv } from '../lib/crm/lv';

const r = (t: string) => `<w:r><w:t xml:space="preserve">${t}</w:t></w:r>`;
const p = (...runs: string[]) => `<w:p>${runs.join('')}</w:p>`;
const text = (xml: string) => [...xml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('');
const docText = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)['word/document.xml']!).replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '').replace(/\u00a0/g, ' ');

describe('percentá slovom', () => {
  it.each([[1, 'jedno', 'percento'], [3, 'tri', 'percentá'], [2, 'dve', 'percentá'], [5, 'päť', 'percent'], [3.5, 'tri celé päť', 'percenta'], [2.5, 'dve celé päť', 'percenta'], [2.05, 'dve celé nula päť', 'percenta'], [1.05, 'jedna celá nula päť', 'percenta']])('%s', (n, w, u) => {
    expect(percentWordsSk(n)).toEqual({ words: w, unit: u });
  });
});

describe('interpunkcia pri doplnení', () => {
  it('medzera pred bodkou a čiarkou zmizne, dvojitá medzera pred hodnotou tiež', () => {
    expect(text(fillParagraphXml(p(r('do ........ .')), ['31. 5. 2027']).xml)).toBe('do 31. 5. 2027.');
    expect(text(fillParagraphXml(p(r('sídlom: ...... , IČO')), ['Hlavná 1']).xml)).toBe('sídlom: Hlavná 1, IČO');
    expect(text(fillParagraphXml(p(r('výške  ...... ,- EUR')), ['3 000']).xml)).toBe('výške 3 000,- EUR');
  });
  it('hodnota nalepená na text dostane medzeru, pred „a to“ čiarku', () => {
    expect(text(fillParagraphXml(p(r('územie: ......a to:')), ['Hrabušice']).xml)).toBe('územie: Hrabušice, a to:');
    expect(text(fillParagraphXml(p(r('o výmere ......m2')), ['612']).xml)).toBe('o výmere 612 m2');
  });
  it('bodky cez viac behov', () => {
    expect(text(fillParagraphXml(p(r('do ....'), r('.... .')), ['1. 1. 2027']).xml)).toBe('do 1. 1. 2027.');
  });
});

describe('obec, mesto, mestská časť, LV', () => {
  it('názov obce: predložky malé', () => {
    expect(titleCase('NOVÉ MESTO NAD VÁHOM')).toBe('Nové Mesto nad Váhom');
    expect(titleCase('BREZOVÁ POD BRADLOM')).toBe('Brezová pod Bradlom');
    expect(titleCase('LIPTOVSKÝ MIKULÁŠ')).toBe('Liptovský Mikuláš');
  });
  it('mesto alebo obec', () => {
    expect(isTown('Ružomberok')).toBe(true);
    expect(isTown('Liptovská Teplá')).toBe(false);
    expect(isTown('')).toBeNull();
  });
  it('opravy textu: vedenom, mesto/obec, mestská časť', () => {
    const x = p(r('v (obci/meste) Ružomberok, v mestskej časti .........., v okrese Ružomberok, tak ako je zapísané na LV č. 12 vedený Okresným úradom Ružomberok'));
    expect(text(polishParagraphs(x, commonFixes('Ružomberok')).xml)).toBe('v meste Ružomberok, v okrese Ružomberok, tak ako je zapísané na LV č. 12 vedenom Okresným úradom Ružomberok');
    const y = p(r('obce ........ - m.č. ..................... :'));
    expect(text(polishParagraphs(y, commonFixes('Liptovská Teplá')).xml)).toBe('obce ........:');
    // Bratislava má mestské časti: ostanú na doplnenie.
    expect(text(polishParagraphs(x, commonFixes('Bratislava')).xml)).toContain('v mestskej časti ..........');
    // Bez LV sa podľa obce nič nemení, „vedenom“ áno.
    expect(text(polishParagraphs(x, commonFixes(null)).xml)).toContain('(obci/meste)');
  });
  it('miesto podpisu: 1. pád známej obce → 6. pád, inak bez zmeny', () => {
    expect(signPlaceSk('Ružomberok')).toBe('Ružomberku');
    expect(signPlaceSk('Liptovský Mikuláš')).toBe('Liptovskom Mikuláši');
    expect(signPlaceSk('Liptovská Teplá', ['Liptovská Teplá'])).toBe('Liptovskej Teplej');
    expect(signPlaceSk('Ružomberku')).toBe('Ružomberku');
    expect(signPlaceSk('Liptovskom Mikuláši')).toBe('Liptovskom Mikuláši');
    expect(signPlaceSk('Nové Zámky')).toBeNull(); // 1. pád, ktorý nevieme vyskloňovať → bodky a upozornenie
    expect(signPlaceSk('')).toBeNull();
  });
  it('prízemie', () => {
    expect(floorOf('0')).toBe('prízemie');
    expect(floorOf('3')).toBe('3.');
  });
});

const lv = (over: Partial<StoredLv & { ownerShare: string | null; ownerCount: number | null }> = {}) => ({
  lvNo: '777', district: 'Ružomberok', municipality: 'LIPTOVSKÁ TEPLÁ', cadastralArea: 'Liptovská Teplá',
  parcels: [{ register: 'C' as const, number: '501/4', areaM2: 612, kind: 'Zastavaná plocha a nádvorie' }, { register: 'E' as const, number: '501/5', areaM2: 1200, kind: 'Záhrada' }],
  buildings: [{ supisne: '88', parcel: '501/4', description: 'rodinný dom' }], units: [] as StoredLv['units'], ownerShare: '1/1', ownerCount: 1, ...over,
}) as unknown as StoredLv;
const seller: Party = { name: 'Eva Skúšobná', birthName: 'Testová', address: 'Krátka 5, Ružomberok', phone: '0900 000 000', email: 'eva@example.sk', birthDate: '1. 2. 1970' };
const co: Party = { name: 'Peter Skúšobný', address: 'Dlhá 1, Ružomberok', phone: null, email: null, birthDate: '3. 4. 1968' };
const broker: ContractBroker = { name: 'Ján Vzorový', tradeName: null, legalForm: 'fo', ico: '12345678', street: 'Hlavná 1', zip: '034 01', city: 'Ružomberok', email: 'a@example.sk', iban: 'SK0011112222333344445555', phone: null };
const res = (over: Partial<ReservationData> = {}): ReservationData => ({
  model: 'trojdohoda', kind: 'dom', broker, brokerRep: 'Mária Maklérová', seller, coSellers: [], lv: lv(), ws: { rooms: null, floor: null, street: 'Námestie SNP', number: '5' },
  mandate: { lvNo: null, parcelNo: null, areaM2: null }, price: 125000, deposit: 3000, deadline: '31. 1. 2027', signPlace: 'Ružomberok', signDate: '15. 12. 2026', ...over,
});

describe('trojdohoda', () => {
  const doc = `<w:document><w:body>${p(r('Budúci predávajúci'))}${p(r('Meno a priezvisko: Rodné priezvisko:'))}${p(r('Dátum narodenia: Rodné číslo:'))}${p(r('Trvalý pobyt: '))}${p(r('E-mail:'))}${p(r('(ďalej len „budúci predávajúci“)'))}${p(r('Budúci kupujúci'))}${p(r('Meno a priezvisko:'))}
${p(r('Budúci predávajúci je vlastníkom /podielovým spoluvlastníkom, každý v podiele ½/ nehnuteľností'))}
${p(r('rodinného domu – stavby so súpisným č. ........., na ul. ................., v ................, ktorý je postavený na pozemku s parc. číslom ........., v podiele 1/1, t.j. vcelku, '))}
${p(r('pozemku s par. č. .........., druh pozemku – Zastavané plochy a nádvoria, s výmerou .......... m2, parcela registra „C“ / „E“, v podiele 1/1, t.j. vcelku,'))}
${p(r('pozemku s par. č. .........., druh pozemku – Záhrady, s výmerou .......... m2, parcela registra „C“ / „E“, v podiele 1/1, t.j. vcelku.'))}
${p(r('prvú časť kúpnej ceny vo výške ............ EUR (slovom: ............ ) (ďalej len „záloha“)'))}
${p(r('V ........................ dňa ........................'))}</w:body></w:document>`;

  it('predávajúci: dátum narodenia, rodné priezvisko a spoluvlastník vo vlastnom bloku', () => {
    const o = fillReservationXml(doc, res({ coSellers: [co], lv: lv({ ownerShare: '1/2', ownerCount: 2 } as never) }));
    const t = text(o.xml);
    expect(t).toContain('Meno a priezvisko: Eva Skúšobná Rodné priezvisko: Testová');
    expect(t).toContain('Dátum narodenia: 1. 2. 1970');
    expect(t).toContain('aMeno a priezvisko: Peter Skúšobný');
    expect(t).toContain('Dátum narodenia: 3. 4. 1968');
    expect(t).toContain('Trvalý pobyt: Dlhá 1, Ružomberok');
    expect(t).toContain('Budúci predávajúci sú podielovými spoluvlastníkmi, každý v podiele 1/2, nehnuteľností');
    // podiel pri stavbe aj pozemkoch podľa LV, nie natvrdo 1/1
    expect(t).not.toContain('1/1, t.j. vcelku');
    expect(t).toContain('ktorý je postavený na pozemku s parc. číslom 501/4, v podiele 1/2,');
    expect(o.warnings.join(' ')).toMatch(/každý je v dohode uvedený ako budúci predávajúci/);
  });
  it('záloha vyššia než cena a desatinné sumy dajú upozornenie', () => {
    expect(fillReservationXml(doc, res({ price: 100000, deposit: 120000 })).warnings.join(' ')).toMatch(/Záloha je rovnaká alebo vyššia/);
    expect(fillReservationXml(doc, res({ price: 100000.5, deposit: 3000 })).warnings.join(' ')).toMatch(/nie je celé číslo/);
    expect(fillReservationXml(doc, res({ price: 100000, deposit: 3000 })).warnings.join(' ')).not.toMatch(/Záloha je rovnaká|nie je celé číslo/);
  });
  it('druh pozemku z LV malým písmenom, register z LV, slovom s „eur“, podpis v 6. páde', () => {
    const t = text(fillReservationXml(doc, res()).xml);
    expect(t).toContain('pozemku s par. č. 501/4, druh pozemku – zastavaná plocha a nádvorie, s výmerou 612 m2, parcela registra „C“');
    expect(t).toContain('pozemku s par. č. 501/5, druh pozemku – záhrada, s výmerou 1 200 m2, parcela registra „E“, v podiele 1/1, t.j. vcelku.');
    expect(t).toContain('(slovom: tritisíc eur)');
    expect(t).toContain('V Ružomberku dňa 15. 12. 2026');
    expect(t).toContain('je vlastníkom nehnuteľností');
  });
  it('bez záhrady na LV: riadok sa vynechá a predchádzajúci končí bodkou', () => {
    const t = text(fillReservationXml(doc, res({ lv: lv({ parcels: [{ register: 'C', number: '501/4', areaM2: 612, kind: 'Zastavaná plocha a nádvorie' }] } as never) })).xml);
    expect(t).not.toContain('Záhrady');
    expect(t).toContain('v podiele 1/1, t.j. vcelku.');
  });
  it('pozemok s viac parcelami: riadky sa doplnia pre každú parcelu', () => {
    const ps = [1, 2, 3, 4].map((n) => ({ register: 'C' as const, number: `10/${n}`, areaM2: 100 * n, kind: 'Orná pôda' }));
    const t = text(fillReservationXml(doc, res({ kind: 'pozemok', lv: lv({ parcels: ps, buildings: [] } as never) })).xml);
    for (const n of [1, 2, 3, 4]) expect(t).toContain(`pozemku s par. č. 10/${n}, druh pozemku – orná pôda, s výmerou ${n}00 m2`);
    expect(t).toMatch(/10\/4[^]*t\.j\. vcelku\./);
  });
});

describe('expres dohoda: tabuľky', () => {
  const tc = (inner = '<w:p/>') => `<w:tc>${inner}</w:tc>`;
  const tr = (...c: string[]) => `<w:tr>${c.join('')}</w:tr>`;
  const parcelTbl = `<w:tbl>${tr(tc(p(r('POZEMKU'))))}${tr(tc(p(r('s parcelným číslom:'))), tc(p(r('druh pozemku:'))), tc(p(r('o výmere:'))), tc(p(r('parcela registra:'))))}${tr(tc(), tc(), tc(p(r('m2'))), tc(p(r('„C“/“E“'))))}</w:tbl>`;
  it('výmera s jednotkou, register z LV', () => {
    const o = fillReservationXml(`<w:document><w:body>${p(r('ako aj'))}${parcelTbl}${p(r('ako aj'))}${parcelTbl}</w:body></w:document>`, res({ model: 'express' }));
    const t = text(o.xml);
    expect(t).toContain('501/4zastavaná plocha a nádvorie612 m2„C“');
    expect(t).toContain('501/5záhrada1 200 m2„E“');
  });
});

describe('preberací protokol', () => {
  it('prízemie, adresa, každý predávajúci so svojou adresou', () => {
    const d = { lv: lv({ units: [{ entrance: '1', floor: '0', number: '3', commonShare: null }], parcels: [] } as never), kind: 'byt' as const, mandate: { lvNo: null, parcelNo: null, areaM2: null }, address: 'Námestie SNP 5' };
    expect(describeProperty(d)).toContain('byt č. 3, prízemie, vchod 1, Námestie SNP 5');
    const x = `<w:document><w:body>${p(r('Predávajúci:'))}${p(r('V ........ dňa ........'))}</w:body></w:document>`;
    const t = text(fillHandoverXml(x, { ...d, seller, coSellers: [co], signPlace: 'Ružomberok', signDate: '1. 2. 2027' }).xml);
    expect(t).toContain('Eva Skúšobná, Krátka 5, Ružomberok; Peter Skúšobný, Dlhá 1, Ružomberok');
    expect(t).toContain('V Ružomberku dňa 1. 2. 2027');
  });
});

const S = '/mnt/project-files/rozia/sablony-import/';
describe.skipIf(!existsSync(S))('skutočné šablóny: čistota výstupu', () => {
  const contract = (file: string, over: Partial<ContractData> = {}) => {
    const d: ContractData = { variant: { transaction: 'predaj', place: 'mimo-priestorov', exclusive: true }, broker: { ...broker, vatPayer: false }, kind: 'byt',
      client: { name: 'Eva Skúšobná', address: 'Krátka 5', phone: null, email: null }, lv: lv({ units: [{ entrance: '2', floor: '0', number: '1', commonShare: '1/40' }], municipality: 'RUŽOMBEROK', cadastralArea: 'Ružomberok' } as never),
      ws: { street: 'Námestie SNP', number: '5', floor: null }, mandate: { lvNo: null, parcelNo: null, areaM2: null }, askingPrice: 125000, commissionPct: 3, validUntil: '31. 5. 2027', signPlace: 'Ružomberok', signDate: '15. 12. 2026', ...over };
    return docText(fillContractDocx(new Uint8Array(readFileSync(S + 'zmluvy o sprostredkovaní/' + file)), d).bytes);
  };
  it('zmluva o sprostredkovaní predaja (byt): žiadne zvyšky vzoru', () => {
    const t = contract('Dohoda o sprostredkovani predaja - spotrebitel_mimo priestorov_exkluzivna 1.3.docx');
    expect(t).toContain('bytu č. 1 na prízemí bytového domu so súp. č. 88 na ulici Námestie SNP 5, číslo vchodu 2 v meste Ružomberok, v okrese Ružomberok');
    expect(t).toContain('vedenom Okresným úradom');
    expect(t).not.toMatch(/vedený Okresným|obci\/meste|mestskej časti|pozn\.: vybrať|je platiteľom DPH a/);
    expect(t).toContain('provízie je 3% (slovom: tri percentá)');
    expect(t).toContain('Sprostredkovateľ nie je platiteľom DPH.');
    expect(t).toContain('V Ružomberku dňa 15. 12. 2026');
  });
  it('rezervačné dohody: žiadne „vedený“, „zastúpená“ pri FO, ani vzor adresy kancelárie', () => {
    for (const [f, model, kind] of [['Rezervacna-dohoda-dom-express_v2.3.docx', 'express', 'dom'], ['rezervacna_trojdohoda_dom_v2.5.docx', 'trojdohoda', 'dom'], ['rezervacna_trojdohoda_byt_v2.5.docx', 'trojdohoda', 'byt']] as const) {
      const t = docText(fillReservationDocx(new Uint8Array(readFileSync(S + 'Rezervácia nehnuteľnosti/' + f)), res({ model, kind })).bytes);
      expect(t, f).not.toMatch(/vedený Okresným|zastúpená|ak je iná ako sídlo|m\.č\. \.{3}|V Ružomberok /);
      expect(t, f).toContain('V Ružomberku dňa 15. 12. 2026');
    }
  });
});

describe('hlavička zmluvy: adresa kancelárie', () => {
  it('riadok „adresa kancelárie“ dostane kanceláriu namiesto poznámky zo šablóny', () => {
    const cell = (t: string) => `<w:tc><w:p><w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p></w:tc>`;
    const row = (a: string, b: string) => `<w:tr>${cell(a)}${cell(b)}</w:tr>`;
    const x = `<w:document><w:body><w:tbl>${row('názov spoločnosti:', '')}${row('adresa kancelárie:', 'ak je iná ako sídlo')}</w:tbl></w:body></w:document>`;
    const t = text(fillContractXml(x, { variant: { transaction: 'predaj', place: 'v-priestoroch', exclusive: false }, broker, kind: 'byt' } as unknown as ContractData).xml);
    expect(t).toContain('Podhora 55, 034 01 Ružomberok');
    expect(t).not.toContain('ak je iná ako sídlo');
  });
});

describe('žlté zvýraznenie', () => {
  const hr = (t: string) => `<w:r><w:rPr><w:highlight w:val="yellow"/></w:rPr><w:t xml:space="preserve">${t}</w:t></w:r>`;
  const para = (...runs: string[]) => `<w:p>${runs.join('')}</w:p>`;
  it('z doplneného textu zmizne, na bodkách ostane', () => {
    const tpl = `<w:body>${para(hr('cena ...... EUR'))}${para(hr('meno ......, tel. ......'))}${para(hr('iné'))}</w:body>`;
    const out = `<w:body>${para(hr('cena 125 000 EUR'))}${para(hr('meno Eva, '), hr('tel. ......'))}${para(hr('iné'))}</w:body>`;
    const x = clearFilledHighlights(tpl, out);
    const ps = x.match(/<w:p>[\s\S]*?<\/w:p>/g)!;
    expect(ps[0]).not.toContain('w:highlight');
    expect(ps[1]).toContain('<w:highlight w:val="yellow"/></w:rPr><w:t xml:space="preserve">......</w:t>');
    expect(ps[1]!.match(/w:highlight/g)).toHaveLength(1);
    expect(ps[2]).not.toContain('w:highlight');
  });
  it.skipIf(!existsSync(S))('skutočná zmluva: vyplnená cena a provízia nie sú žlté', () => {
    const d: ContractData = { variant: { transaction: 'predaj', place: 'mimo-priestorov', exclusive: true }, broker: { ...broker, vatPayer: false }, kind: 'byt',
      client: { name: 'Eva Skúšobná', address: 'Krátka 5', phone: null, email: null }, lv: lv({ units: [{ entrance: '2', floor: '0', number: '1', commonShare: '1/40' }], municipality: 'RUŽOMBEROK', cadastralArea: 'Ružomberok' } as never),
      ws: { street: 'Námestie SNP', number: '5', floor: null }, mandate: { lvNo: null, parcelNo: null, areaM2: null }, askingPrice: 125000, commissionPct: 3, validUntil: '31. 5. 2027', signPlace: 'Ružomberok', signDate: '15. 12. 2026' };
    const out = strFromU8(unzipSync(fillContractDocx(new Uint8Array(readFileSync(S + 'zmluvy o sprostredkovaní/Dohoda o sprostredkovani predaja - spotrebitel_mimo priestorov_exkluzivna 1.3.docx')), d).bytes)['word/document.xml']!);
    const lit = [...out.matchAll(/<w:r[ >][\s\S]*?<\/w:r>/g)].filter((m) => m[0].includes('<w:highlight')).map((m) => m[0].replace(/<[^>]+>/g, '')).join('|');
    expect(lit).not.toMatch(/125 000|tri percentá|31\. 5\. 2027|Námestie SNP/);
  });
});

describe('žlté zvýraznenie v jednom behu', () => {
  it('beh s vyplneným textom aj bodkami: žlté ostanú len bodky', () => {
    const r = '<w:r><w:rPr><w:b/><w:highlight w:val="yellow"/></w:rPr><w:t xml:space="preserve">e-mail: a@b.sk, tel.: .......</w:t></w:r>';
    const x = clearFilledHighlights('<w:p><w:r><w:t>x</w:t></w:r></w:p>', `<w:p>${r}</w:p>`);
    expect(x).toContain('<w:rPr><w:b/></w:rPr><w:t xml:space="preserve">e-mail: a@b.sk, tel.: </w:t>');
    expect(x).toContain('<w:rPr><w:b/><w:highlight w:val="yellow"/></w:rPr><w:t xml:space="preserve">.......</w:t>');
  });
});

describe('červené písmo a voľby v lomkách', () => {
  it('doplnený text je čierny a bez zvýraznenia, voľba v lomkách ostane označená', () => {
    const rr = (t: string) => `<w:r><w:rPr><w:color w:val="FF0000"/><w:highlight w:val="yellow"/></w:rPr><w:t xml:space="preserve">${t}</w:t></w:r>`;
    const blue = '<w:r><w:rPr><w:color w:val="0000FF"/></w:rPr><w:t>modrá</w:t></w:r>';
    const x = clearFilledHighlights('', `<w:p>${rr('do 31. 1. 2027 ')}${rr('/podielového spoluvlastníctva, každý v podiele ½')}${rr('/')}${rr(' LV č. 501/4')}${blue}</w:p>`);
    const runs = x.match(/<w:r>[\s\S]*?<\/w:r>/g)!;
    expect(runs[0]).not.toMatch(/w:color|w:highlight/);
    expect(runs[1]).toContain('FF0000');
    expect(runs[2]).toContain('w:highlight');
    expect(runs[3]).not.toMatch(/w:color|w:highlight/);
    expect(runs[4]).toContain('0000FF');
  });
});

describe('meno v zmluve o sprostredkovaní a izby', () => {
  it('rodné priezvisko za čiarkou, rovnaké ako priezvisko sa vynechá', async () => {
    const { contractPersonName, roomsSk } = await import('../lib/crm/contract');
    expect(contractPersonName('Mária Vzorová r. Nováková')).toBe('Mária Vzorová, rod. Nováková');
    expect(contractPersonName('Ján Vzorový r. Vzorový')).toBe('Ján Vzorový');
    expect(contractPersonName('Ján Vzorový')).toBe('Ján Vzorový');
    expect([1, 2, 4, 5].map(roomsSk)).toEqual(['1 izba', '2 izby', '4 izby', '5 izieb']);
  });
});

describe('poradie mena z LV nie je isté', () => {
  it('tri slová ostanú z LV a vyvolajú upozornenie', async () => {
    const { nameOrderUnsure } = await import('../lib/crm/lv');
    expect(nameOrderUnsure('Kováč Ján Peter')).toBe(true);
    expect(nameOrderUnsure('Novák Ján')).toBe(false);
    expect(nameOrderUnsure('Kováč Ján Peter r. Nováková')).toBe(true);
  });
});
