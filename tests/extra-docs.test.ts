import { describe, expect, it } from 'vitest';
import { extraBlocks, extraDocCode, isExtraDoc, type ExtraData } from '../lib/crm/extra-docs';

const lv = {
  lvNo: '2471', district: 'Ružomberok', municipality: 'LIPTOVSKÁ TEPLÁ', cadastralArea: 'Liptovská Teplá',
  parcels: [{ register: 'C' as const, number: '501/4', areaM2: 612, kind: 'Zastavané plochy a nádvoria' }],
  buildings: [{ supisne: '88', parcel: '501/4', description: 'bytový dom' }],
  units: [{ entrance: '1', floor: '2', number: '7', commonShare: '5512/100000' }],
  ownerShare: '1/1', ownerCount: 1,
};
const base = (doc: ExtraData['doc']): ExtraData => ({
  doc, kind: 'byt', seller: { name: 'Mária Vzorová', address: 'Hlavná 1, Ružomberok', phone: '+421 900 000 000', email: null, birthDate: '1. 2. 1980' },
  lv, mandate: { lvNo: null, parcelNo: null, areaM2: 68 }, address: null, signPlace: 'Ružomberku', signDate: '22. 12. 2026',
  brokerRep: 'Ján Maklér',
});
const text = (d: ExtraData) => extraBlocks(d).blocks.map((b) => b.text).join('\n');

describe('ďalšie dokumenty', () => {
  it('kódy a audit', () => {
    expect(isExtraDoc('upi')).toBe(true);
    expect(isExtraDoc('iny')).toBe(false);
    expect(extraDocCode('obhliadka')).toBe('dalsie-obhliadka');
  });
  it('plnomocenstvo energií: byt, LV, bez rodného čísla', () => {
    const t = text(base('plnomocenstvo-energie'));
    expect(t).toContain('bytu č. 7');
    expect(t).toContain('LV č. 2471');
    expect(t).toContain('Mária Vzorová');
    expect(t).toContain('rodné číslo: ......');
  });
  it('plnomocenstvo na prevod: LV a okres', () => {
    const t = text(base('plnomocenstvo-prevod'));
    expect(t).toContain('LV č. 2471');
    expect(t).toContain('okres Ružomberok');
  });
  it('žiadosť o ÚPI: parcela a katastrálne územie', () => {
    const t = text({ ...base('upi'), kind: 'pozemok' });
    expect(t).toContain('parcelné číslo 501/4');
    expect(t).toContain('katastrálnom území Liptovská Teplá');
  });
  it('obhliadka: maklér a nehnuteľnosť', () => {
    const t = text(base('obhliadka'));
    expect(t).toContain('Ján Maklér');
    expect(t).toContain('LV č. 2471');
  });
});

describe('ďalšie dokumenty: viac vlastníkov a tvary', () => {
  const two = (doc: ExtraData['doc']): ExtraData => ({ ...base(doc), coSellers: [{ name: 'Peter Vzorový', address: null, phone: null, email: null }], lv: { ...lv, ownerShare: '1/2', ownerCount: 2 } });
  it('plnomocenstvo na prevod: množné číslo', () => {
    const t = text(two('plnomocenstvo-prevod'));
    expect(t).toContain('Ako splnomocnitelia a spoluvlastníci');
    expect(t).toContain('splnomocňujeme splnomocnenca, aby v našom mene');
    expect(t).toContain('každý v podiele 1/2');
    expect(t).toContain('Splnomocnitelia udeľujú');
    expect(t).not.toMatch(/LV č\. 2471.*LV č\. 2471/);
  });
  it('plnomocenstvo energií: množné číslo', () => {
    const t = text(two('plnomocenstvo-energie'));
    expect(t).toContain('Splnomocnitelia previedli');
    expect(t).toContain('v ich mene odhlásil');
  });
  it('miesto podpisu v 1. páde sa dá do 6. pádu', () => {
    expect(text({ ...base('upi'), signPlace: 'Ružomberok' })).toContain('V Ružomberku dňa');
  });
  it('obhliadka: počet izieb v správnom tvare', () => {
    expect(text({ ...base('obhliadka'), ws: { street: null, number: null, rooms: '5', floor: null } })).toContain('5 izieb');
    expect(text({ ...base('obhliadka'), ws: { street: null, number: null, rooms: '1', floor: null } })).toContain('1 izba');
  });
  it('žiadosť o ÚPI: viac parciel v množnom čísle, druh malými', () => {
    const t = text({ ...base('upi'), kind: 'pozemok', lv: { ...lv, buildings: [], units: [], parcels: [{ register: 'C', number: '1', areaM2: 10, kind: 'Záhrada' }, { register: 'C', number: '2', areaM2: 20, kind: 'Orná pôda' }] } });
    expect(t).toContain('na pozemky: parcelné číslo 1, druh pozemku záhrada');
    expect(t).toContain('ktoré sa nachádzajú');
  });
});
