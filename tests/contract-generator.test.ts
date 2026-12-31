import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { purchaseBlocks, purchaseDocx, type PurchaseData } from '../lib/crm/purchase';
import { leaseBlocks, isLeaseKind, LEASE_CODE, type LeaseData } from '../lib/crm/lease';
import { extraBlocks } from '../lib/crm/extra-docs';
import { generatorDocs } from '../lib/crm/doc-generator';

// Vymyslené prípady (žiadne skutočné osobné údaje).
const byt = { lvNo: '1500', district: 'Ružomberok', municipality: 'RUŽOMBEROK', cadastralArea: 'Ružomberok', parcels: [{ register: 'C' as const, number: '10/3', areaM2: 400, kind: 'Zastavané plochy a nádvoria' }], buildings: [{ supisne: '12', parcel: '10/3', description: 'bytový dom' }], units: [{ entrance: '2', floor: '3', number: '15', commonShare: '3200/100000' }], ownerShare: '1/1', ownerCount: 1 };
const dom = { lvNo: '900', district: 'Liptovský Mikuláš', municipality: 'LIPTOVSKÁ SIELNICA', cadastralArea: 'Liptovská Sielnica', parcels: [{ register: 'C' as const, number: '77', areaM2: 150, kind: 'Zastavané plochy a nádvoria' }, { register: 'C' as const, number: '78', areaM2: 800, kind: 'Záhrada' }], buildings: [{ supisne: '41', parcel: '77', description: 'rodinný dom' }], units: [], ownerShare: '1/3', ownerCount: 3 };
const pozemok = { lvNo: '300', district: 'Ružomberok', municipality: 'LIPTOVSKÁ TEPLÁ', cadastralArea: 'Liptovská Teplá', parcels: [{ register: 'E' as const, number: '1001', areaM2: 2500, kind: 'Orná pôda' }, { register: 'E' as const, number: '1002', areaM2: 1300, kind: 'Trvalý trávnatý porast' }], buildings: [], units: [], ownerShare: '1/2', ownerCount: 2 };
const P = (name: string, extra: Partial<{ address: string | null; birthDate: string | null }> = {}) => ({ name, address: 'Hlavná 1, Ružomberok', phone: null, email: null, birthDate: '1. 1. 1980', ...extra });
const text = (b: { text: string }[]) => b.map((x) => x.text).join('\n');
const pur = (over: Partial<PurchaseData>) => purchaseBlocks({ kind: 'byt', sellers: [P('Eva Vzorová')], lv: byt, ws: { street: 'Hlavná', number: '12', rooms: '3', floor: '3' }, mandate: { lvNo: null, parcelNo: null, areaM2: 64.5 }, price: 120000, deposit: 5000, payment: 'uschova', signPlace: 'Ružomberok', signDate: '24. 12. 2026', ...over });

describe('generátor: kúpna zmluva na vymyslených prípadoch', () => {
  it('byt s hypotékou, jeden vlastník, výmera a poschodie', () => {
    const r = pur({ payment: 'uver' });
    const t = text(r.blocks);
    expect(t).toContain('byt č. 15 na 3. poschodí, vo vchode č. 2');
    expect(t).toContain('64,5 m²');
    expect(t).toContain('3200/100000');
    expect(t).toContain('z úveru poskytnutého bankou');
    expect(t).toContain('V Ružomberku dňa 24. 12. 2026');
    expect(t).toContain('115 000 EUR');
  });
  it('dom: traja spoluvlastníci s rovnakým podielom, všetci v zmluve', () => {
    const r = pur({ kind: 'dom', lv: dom, sellers: [P('Anna Prvá'), P('Boris Druhý'), P('Cyril Tretí')], ws: null, payment: 'ucet' });
    const t = text(r.blocks);
    expect(t).toContain('každý v podiele 1/3');
    expect(t).toContain('Predávajúci 3');
    expect(t).toContain('súpisným číslom 41');
    expect(t).toContain('parcela č. 78');
  });
  it('dom: spoluvlastníci s rôznymi podielmi sa nedomýšľajú, podiel ostane na doplnenie', () => {
    const r = pur({ kind: 'dom', lv: { ...dom, ownerShare: '1/4', ownerCount: 2 }, sellers: [P('Anna Prvá'), P('Boris Druhý')], ws: null });
    expect(text(r.blocks)).toContain('podiely ostatných predávajúcich: ...../.....');
    expect(r.manual).toContain('podiely spoluvlastníkov');
  });
  it('pozemok: obe parcely, výmery a druh pozemku z LV', () => {
    const t = text(pur({ kind: 'pozemok', lv: pozemok, sellers: [P('Dana Prvá'), P('Emil Druhý')], ws: null }).blocks);
    expect(t).toContain('parcela č. 1001');
    expect(t).toContain('parcela č. 1002');
    expect(t).toContain('orná pôda');
    expect(t).toContain('2 500 m²');
  });
  it('chýbajúce údaje sa nedomýšľajú: bodky a zoznam ručne', () => {
    const r = pur({ lv: null, sellers: [{ name: 'Fero Bezúdajov', address: null, phone: null, email: null }], price: null, deposit: null, signPlace: null, signDate: null, ws: null });
    const t = text(r.blocks);
    expect(t).toContain('......');
    expect(r.manual).toEqual(expect.arrayContaining(['číslo LV', 'adresa predávajúceho', 'dátum narodenia predávajúceho']));
    expect(t).not.toMatch(/LV č\. \d/);
  });
  it('rodné číslo sa nikdy nedopĺňa', () => {
    expect(text(pur({}).blocks)).toMatch(/rodné číslo: \.{5,}/);
  });
});

describe('generátor: nájomná zmluva', () => {
  const lease = (over: Partial<LeaseData> = {}) => leaseBlocks({ kind: 'byt', landlords: [P('Eva Vzorová')], lv: byt, ws: { street: 'Hlavná', number: '12', rooms: '2', floor: '3' }, mandate: { lvNo: null, parcelNo: null, areaM2: 52 }, rent: 650, services: 90, deposit: 1300, start: '1. 2. 2027', end: null, signPlace: 'Ružomberok', signDate: '24. 12. 2026', ...over });
  it('kódy a druhy', () => {
    expect(LEASE_CODE.test('najomna-zmluva-byt')).toBe(true);
    expect(LEASE_CODE.test('najomna-zmluva-pozemok')).toBe(false);
    expect(isLeaseKind('pozemok')).toBe(false);
    expect(isLeaseKind('dom')).toBe(true);
  });
  it('byt na neurčitý čas: nájomné, služby, zábezpeka slovom, nájomca prázdny', () => {
    const r = lease();
    const t = text(r.blocks);
    expect(t).toContain('650 EUR (slovom: šesťstopäťdesiat eur)');
    expect(t).toContain('90 EUR (slovom: deväťdesiat eur)');
    expect(t).toContain('1 300 EUR (slovom: tisíc tristo eur)');
    expect(t).toContain('na dobu neurčitú, od 1. 2. 2027');
    expect(t).toContain('byt č. 15');
    expect(t).toContain('V Ružomberku dňa 24. 12. 2026');
    expect(r.manual).toContain('nájomca (všetky údaje)');
    expect(r.manual).toContain('IBAN prenajímateľa');
  });
  it('doba určitá s koncom', () => {
    expect(text(lease({ end: '31. 1. 2028' }).blocks)).toContain('na dobu určitú, od 1. 2. 2027 do 31. 1. 2028');
  });
  it('dvaja prenajímatelia: množné číslo, rovnopisy a dva podpisy', () => {
    const r = lease({ landlords: [P('Anna Prvá'), P('Boris Druhý')], lv: { ...byt, ownerShare: '1/2', ownerCount: 2 } });
    const t = text(r.blocks);
    expect(t).toContain('každý v podiele 1/2');
    expect(t).toContain('Prenajímateľ 2');
    expect(t).toContain('v 3 rovnopisoch');
    expect(r.blocks.at(-1)!.text).toContain('Nájomca');
  });
  it('bez čísel sa nič nevymyslí', () => {
    const r = lease({ rent: null, services: null, deposit: null, start: null, lv: null, ws: null, mandate: { lvNo: null, parcelNo: null, areaM2: null } });
    expect(r.manual).toEqual(expect.arrayContaining(['nájomné', 'preddavky na služby', 'zábezpeka', 'začiatok nájmu']));
    expect(text(r.blocks)).not.toMatch(/\d+ EUR/);
  });
});

describe('generátor: zoznam dokumentov', () => {
  it('predaj pozemku: ÚPI áno, preberací protokol áno; prenájom: nájomná len pre byt, dom, stavbu', () => {
    expect(generatorDocs('predaj', 'pozemok').map((d) => d.id)).toEqual(expect.arrayContaining(['zmluva', 'rezervacia', 'kupna', 'upi', 'protokol']));
    expect(generatorDocs('predaj', 'byt').some((d) => d.id === 'upi')).toBe(false);
    expect(generatorDocs('prenajom', 'byt').map((d) => d.id)).toEqual(['zmluva', 'najom']);
    expect(generatorDocs('prenajom', 'pozemok').map((d) => d.id)).toEqual(['zmluva']);
  });
});

describe('migrácia 0081', () => {
  it('povolí kódy nájomnej zmluvy a ponechá staré', async () => {
    const { readFileSync } = await import('node:fs');
    const sql = readFileSync('supabase/migrations/0081_lease_contract_audit.sql', 'utf8');
    for (const c of ['najomna-zmluva-(byt|dom|stavba)', 'kupna-zmluva-(byt|dom|pozemok|stavba)', 'dalsie-(plnomocenstvo-energie|plnomocenstvo-prevod|obhliadka|upi)', 'preberaci-protokol-predaj']) expect(sql).toContain(c);
  });
});

describe('nájomná zmluva: gramatika pri viacerých prenajímateľoch', () => {
  it('podmet je v množnom čísle všade', () => {
    const r = leaseBlocks({ kind: 'dom', landlords: [P('Anna Prvá'), P('Boris Druhý')], lv: { ...dom, ownerShare: '1/2', ownerCount: 2 }, ws: null, mandate: { lvNo: null, parcelNo: null, areaM2: null }, rent: 900, services: null, deposit: null, start: null, end: null, signPlace: null, signDate: null });
    const t = text(r.blocks);
    expect(t).toContain('Prenajímatelia sú podielovými spoluvlastníkmi');
    expect(t).toContain('Prenajímatelia vyhlasujú');
    expect(t).toContain('Prenajímatelia prenechávajú');
    expect(t).toContain('Prenajímatelia odovzdajú');
    expect(t).toContain('že sú oprávnení predmet nájmu prenechať');
    expect(t).toContain('sú oprávnení zábezpeku');
    expect(t).toContain('môžu nájom vypovedať');
    expect(t).not.toMatch(/Prenajímateľ (sú|vyhlasujú|prenechávajú|odovzdajú|môžu)/);
  });
});

describe('nájomná zmluva: výpovedná doba a dátumy', () => {
  const base = (over: Partial<LeaseData> = {}) => leaseBlocks({ kind: 'dom', landlords: [{ name: 'Eva Vzorová', address: null, phone: null, email: null }], lv: null, ws: null, mandate: { lvNo: null, parcelNo: null, areaM2: null }, rent: 650, services: null, deposit: null, start: '1. 2. 2027', end: null, signPlace: null, signDate: null, ...over });
  const txt = (n: string) => base({ fields: { notice_months: n } }).blocks.map((x) => x.text).join('\n');
  it('počet mesiacov v správnom tvare', () => {
    expect(txt('1')).toContain('Výpovedná doba je 1 mesiac a začína');
    expect(txt('3')).toContain('Výpovedná doba je 3 mesiace a začína');
    expect(txt('6')).toContain('Výpovedná doba je 6 mesiacov a začína');
  });
  it('koniec nájmu pred začiatkom sa nahlási', () => {
    expect(base({ end: '1. 1. 2027' }).manual.join(' ')).toMatch(/koniec nájmu je pred začiatkom/);
    expect(base({ end: '1. 2. 2028' }).manual.join(' ')).not.toMatch(/koniec nájmu je pred/);
  });
});
