import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { purchaseBlocks, purchaseDocx, purchaseMarkdown, purchaseTemplateCode, PURCHASE_CODE, type PurchaseData } from '../lib/crm/purchase';

const lv = {
  lvNo: '2471', district: 'Ružomberok', municipality: 'LIPTOVSKÁ TEPLÁ', cadastralArea: 'Liptovská Teplá',
  parcels: [{ register: 'C' as const, number: '501/4', areaM2: 612, kind: 'Zastavané plochy a nádvoria' }, { register: 'C' as const, number: '501/5', areaM2: 1200.5, kind: 'Záhrada' }],
  buildings: [{ supisne: '88', parcel: '501/4', description: 'rodinný dom' }],
  units: [{ entrance: '1', floor: '2', number: '7', commonShare: '5512/100000' }],
  ownerShare: '1/2', ownerCount: 2,
};
const base = (over: Partial<PurchaseData> = {}): PurchaseData => ({
  kind: 'byt', sellers: [{ name: 'Mária Vzorová', address: 'Hlavná 1, Ružomberok', phone: '+421 900 000 000', email: 'maria@example.sk', birthDate: '1. 2. 1980' }, { name: 'Peter Vzorový', address: null, phone: null, email: null }],
  lv, ws: { street: 'Hlavná', number: '1', rooms: '3', floor: '2' }, mandate: { lvNo: null, parcelNo: null, areaM2: null },
  price: 149900, deposit: 3000, payment: 'uschova', signPlace: 'Ružomberku', signDate: '15. 12. 2026', ...over,
});
const all = (d: PurchaseData) => purchaseBlocks(d).blocks.map((b) => b.text).join('\n');

describe('kúpna zmluva: miesto podpisu a jeden predávajúci', () => {
  it('miesto podpisu v 1. páde sa dá do 6. pádu', () => {
    expect(all(base({ signPlace: 'Ružomberok' }))).toContain('V Ružomberku dňa 15. 12. 2026');
  });
  it('jeden predávajúci: jednotné číslo', () => {
    const t = all(base({ sellers: [base().sellers[0]!], lv: { ...lv, ownerCount: 1, ownerShare: '1/1' } }));
    expect(t).toContain('Predávajúci vyhlasuje, že na predmete kúpy neviaznu');
    expect(t).not.toContain('predávajú predmet');
  });
});

describe('kúpna zmluva', () => {
  it('kód šablóny a audit', () => {
    expect(purchaseTemplateCode('byt')).toBe('kupna-zmluva-byt');
    expect(PURCHASE_CODE.test('kupna-zmluva-dom')).toBe(true);
    expect(PURCHASE_CODE.test('kupna-zmluva-iny')).toBe(false);
  });
  it('byt: LV, byt, podiel, cena slovom, záloha a zvyšok', () => {
    const t = all(base());
    expect(t).toContain('na liste vlastníctva č. 2471');
    expect(t).toContain('byt č. 7 na 2. poschodí, vo vchode č. 1');
    expect(t).toContain('súpisným číslom 88');
    expect(t).toContain('5512/100000');
    expect(t).toContain('149 900 EUR (slovom: stoštyridsaťdeväťtisíc deväťsto eur)');
    expect(t).toContain('3 000 EUR (slovom: tritisíc eur)');
    expect(t).toContain('146 900 EUR');
    expect(t).toContain('podielovými spoluvlastníkmi, každý v podiele 1/2');
    expect(t).toContain('Predávajúci predávajú predmet kúpy');
    expect(t).toContain('Predávajúci vyhlasujú, že na predmete kúpy neviaznu');
    expect(t).toContain('Liptovská Teplá');
  });
  it('dva predávajúci → číslované strany, dva podpisy + kupujúci', () => {
    const r = purchaseBlocks(base());
    expect(r.blocks.filter((b) => b.text.startsWith('Predávajúci ')).length).toBeGreaterThanOrEqual(2);
    expect(r.blocks.at(-1)!.text).toContain('Predávajúci 2');
    expect(r.blocks.at(-1)!.text).toContain('Kupujúci');
  });
  it('rodné čísla a kupujúci ostávajú ručne', () => {
    const r = purchaseBlocks(base());
    expect(r.manual).toContain('rodné čísla');
    expect(r.manual).toContain('kupujúci (všetky údaje)');
    expect(r.filled).toContain('číslo LV');
    expect(all(base())).toMatch(/rodné číslo: \.{5,}/);
  });
  it('dom a pozemok', () => {
    const dom = all(base({ kind: 'dom', sellers: [base().sellers[0]!], lv: { ...lv, units: [], ownerCount: 1, ownerShare: '1/1' } }));
    expect(dom).toContain('rodinný dom so súpisným číslom 88');
    expect(dom).toContain('parcela č. 501/5');
    expect(dom).toContain('výlučným vlastníkom');
    const poz = all(base({ kind: 'pozemok', lv: { ...lv, buildings: [], units: [] } }));
    expect(poz).toContain('parcela č. 501/4 (register C), zastavané plochy a nádvoria, o výmere 612 m²');
  });
  it('čl. III bod 1: vlastníctvo podľa LV, nie pevná fráza', () => {
    const poz = all(base({ kind: 'pozemok', sellers: [base().sellers[0]!], lv: { ...lv, buildings: [], units: [], ownerCount: 1, ownerShare: '1/1' } }));
    expect(poz).toContain('že je výlučným vlastníkom predmetu kúpy');
    expect(poz).not.toContain('resp. podielovým');
    const spolu = all(base({ kind: 'pozemok', lv: { ...lv, buildings: [], units: [] } }));
    expect(spolu).toContain('Predávajúci vyhlasujú, že sú podielovými spoluvlastníkmi, každý v podiele 1/2 predmetu kúpy');
  });
  it('bez LV, ceny a zálohy ostanú bodky, bez pádu', () => {
    const r = purchaseBlocks(base({ lv: null, price: null, deposit: null, signDate: null, signPlace: null }));
    expect(r.manual).toContain('kúpna cena');
    expect(r.manual).toContain('číslo LV');
    expect(r.manual).toContain('záloha a dátum rezervačnej dohody');
  });
  it('úhrada na účet vs. úschova', () => {
    expect(all(base({ payment: 'ucet' }))).toContain('bezhotovostným prevodom');
    expect(all(base({ payment: 'uschova' }))).toContain('úschovník');
  });
  it('výmera bytu z karty náboru, inak z pracovného listu, inak bodky', () => {
    expect(all(base({ mandate: { lvNo: null, parcelNo: null, areaM2: 58.5 } }))).toContain('o celkovej výmere bytu 58,5 m²');
    expect(all(base({ ws: { street: null, number: null, rooms: null, floor: null, area: 62 } }))).toContain('o celkovej výmere bytu 62 m²');
    expect(all(base())).toMatch(/o celkovej výmere bytu \.{5,} m²/);
  });
  it('hypotéka: záložné právo banky, úverový prísľub, odstúpenie', () => {
    const t = all(base({ payment: 'uver' }));
    expect(t).toContain('záložného práva v prospech banky');
    expect(t).toContain('úverový prísľub');
    expect(t).toContain('odstúpiť');
    expect(t).toContain('odo dňa schválenia úveru bankou');
    expect(purchaseBlocks(base({ payment: 'uver' })).manual.join()).toContain('banka');
  });
  it('poplatok za vklad: predvolene kupujúci, voliteľne predávajúci alebo rovným dielom', () => {
    expect(all(base())).toContain('Správny poplatok za návrh na vklad hradí kupujúci.');
    expect(all(base({ fee: 'predavajuci' }))).toContain('hradí predávajúci.');
    expect(all(base({ fee: 'polovica' }))).toContain('rovným dielom');
  });
  it('desatinná cena nemá slovný tvar, nepadá', () => {
    expect(all(base({ price: 100000.5 }))).toContain('100 000,5 EUR (slovom: ..');
  });
  it('docx je platný zip s escapovaným textom', () => {
    const { blocks } = purchaseBlocks(base({ sellers: [{ name: 'A & <B>', address: null, phone: null, email: null }] }));
    const files = unzipSync(purchaseDocx(blocks));
    expect(Object.keys(files)).toEqual(expect.arrayContaining(['[Content_Types].xml', 'word/document.xml', 'word/styles.xml']));
    const xml = strFromU8(files['word/document.xml']!);
    expect(xml).toContain('A &amp; &lt;B&gt;');
    expect(xml).toContain('KÚPNA ZMLUVA');
  });
  it('markdown má nadpisy článkov', () => {
    const md = purchaseMarkdown(purchaseBlocks(base()).blocks);
    expect(md).toMatch(/^# KÚPNA ZMLUVA/);
    expect(md).toContain('## Článok IV – Kúpna cena a platobné podmienky');
  });
});
