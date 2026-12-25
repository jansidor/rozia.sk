import { describe, expect, it } from 'vitest';
import { applyProperty, propertyCands, propertyDefs } from '../lib/crm/property-fields';
import { fieldsFor, readFormFields, sanitizeVoiceFields, buildRows, isConflict } from '../lib/crm/doc-fields';
import type { StoredLv } from '../lib/crm/lv';

const lv: StoredLv = {
  lvNo: '2471', district: 'Ružomberok', municipality: 'RUŽOMBEROK', cadastralArea: 'Ružomberok',
  parcels: [{ register: 'C', number: '501/4', areaM2: 612, kind: 'Zastavané plochy' }, { register: 'C', number: '501/5', areaM2: 1200.5, kind: 'Záhrada' }],
  buildings: [{ supisne: '88', parcel: '501/4', description: 'dom' }], units: [{ entrance: '1', floor: '2', number: '7', commonShare: '5512/100000' }],
};
const empty = { lvNo: null, parcelNo: null, areaM2: null };

describe('popis nehnuteľnosti: zdroje', () => {
  it('z LV, pracovného listu a karty náboru, s pôvodom', () => {
    const c = propertyCands('dom', lv, { street: 'Hlavná', number: '5', parcel: '501/9' }, { lvNo: '9999', parcelNo: '501/4', areaM2: null });
    expect(c.p_municipality).toEqual([{ value: 'Ružomberok', source: 'lv' }]);
    expect(c.p_street![0]).toEqual({ value: 'Hlavná', source: 'pracovny-list' });
    expect(c.p_lv!.map((x) => x.source)).toEqual(['lv', 'nabor']);
    expect(c.p_parcel!.map((x) => x.source)).toEqual(['lv', 'pracovny-list']);
    expect(c.p_parcel2![0]!.value).toBe('501/5');
    expect(c.p_area2![0]!.value).toBe('1200,5');
  });
  it('obec z pracovného listu len ak ju LV nemá; bez LV z karty a listu', () => {
    expect(propertyCands('pozemok', null, { city: 'Lisková', parcel: '12' }, { lvNo: '55', parcelNo: null, areaM2: 800 }).p_municipality).toEqual([{ value: 'Lisková', source: 'pracovny-list' }]);
    expect(propertyCands('pozemok', lv, { city: 'Iné' }, empty).p_municipality).toHaveLength(1);
    const c = propertyCands('pozemok', null, { parcel: '12' }, { lvNo: '55', parcelNo: null, areaM2: 800 });
    expect(c.p_area![0]).toEqual({ value: '800', source: 'nabor' });
  });
  it('rozpor LV a karty sa v riadkoch formulára označí ako konflikt', () => {
    const rows = buildRows({ doc: 'rezervacia', todayIso: '2027-01-01', askingPrice: null, salePrice: null, areaMandate: null, areaWorksheet: null, lv, contractDue: null, brokerCity: null, sellerCount: 1, sellerNames: [], kind: 'dom', ws: null, mandateLvNo: '9999', mandateParcel: null });
    expect(isConflict(rows.find((r) => r.def.key === 'p_lv')!)).toBe(true);
    expect(isConflict(rows.find((r) => r.def.key === 'p_municipality')!)).toBe(false);
  });
});

describe('popis nehnuteľnosti: efektívny LV', () => {
  it('nezmenené hodnoty nechajú LV na pokoji (dom na dvoch LV ostane s oboma číslami)', () => {
    const split: StoredLv = { ...lv, landLvNo: '29', buildingLvNo: '1855' };
    const P = Object.fromEntries(Object.entries(propertyCands('dom', split, null, empty)).map(([k, v]) => [k, v[0]!.value]));
    const r = applyProperty('dom', { lv: split, ws: null, mandate: empty }, P);
    expect(r.touched).toBe(false);
    expect(r.lv).toEqual(split);
  });
  it('oprava obce a LV, druhá parcela preč, výmera pod stavbou', () => {
    const P = { p_municipality: 'Lisková', p_lv: '100', p_parcel2: '', p_area: '650' };
    const r = applyProperty('dom', { lv, ws: null, mandate: empty }, P);
    expect(r.lv!.municipality).toBe('Lisková');
    expect(r.lv!.lvNo).toBe('100');
    expect(r.lv!.parcels.map((p) => p.number)).toEqual(['501/4']);
    expect(r.lv!.parcels[0]!.areaM2).toBe(650);
    expect(lv.parcels).toHaveLength(2); // pôvodný LV sa nemení
  });
  it('bez LV zo samotných polí; mestská časť sa vráti zvlášť', () => {
    const r = applyProperty('byt', { lv: null, ws: null, mandate: empty }, { p_unit: '3', p_supisne: '12', p_municipality: 'Bratislava', p_city_part: 'Ružinov', p_street: 'Mlynská', p_number: '4' });
    expect(r.lv!.units[0]).toMatchObject({ number: '3' });
    expect(r.lv!.buildings[0]!.supisne).toBe('12');
    expect(r.lv!.municipality).toBe('Bratislava');
    expect(r.cityPart).toBe('Ružinov');
    expect(r.ws).toMatchObject({ street: 'Mlynská', number: '4' });
  });
  it('bez čohokoľvek nič nevznikne', () => {
    expect(applyProperty('dom', { lv: null, ws: null, mandate: empty }, {}).lv).toBeNull();
  });
  it('pozemok: štyri parcely z formulára, ostatné z LV ostanú', () => {
    const r = applyProperty('pozemok', { lv, ws: null, mandate: empty }, { p_parcel: '501/4', p_area: '612', p_parcel2: '501/5', p_area2: '1200,5', p_parcel3: '7', p_area3: '10', p_kind3: 'orná pôda' });
    expect(r.lv!.parcels.map((p) => p.number)).toEqual(['501/4', '501/5', '7']);
    expect(r.lv!.parcels[2]).toMatchObject({ areaM2: 10, kind: 'orná pôda' });
  });
});

describe('popis nehnuteľnosti: formulár a diktovanie', () => {
  it('odoslané polia p_* sa prečítajú aj bez znalosti druhu nehnuteľnosti', () => {
    const f = readFormFields('zmluva', (n) => ({ f_p_municipality: 'Ružomberok', f_p_parcel3: '77', f_price: '1000' } as Record<string, string>)[n] ?? null, { sellerCount: 1 });
    expect(f).toMatchObject({ p_municipality: 'Ružomberok', p_parcel3: '77', price: '1000' });
  });
  it('hlas smie vyplniť popis nehnuteľnosti, ale nie rodné číslo ani dlhé rady číslic', () => {
    const o = { sellerCount: 1, kind: 'dom' };
    const v = sanitizeVoiceFields('zmluva', { p_municipality: 'Lisková', p_parcel: '501/4', p_lv: '1234567890123', p_supisne: '88' }, o);
    expect(v).toEqual({ p_municipality: 'Lisková', p_parcel: '501/4', p_supisne: '88' });
  });
  it('každý dokument s popisom nehnuteľnosti má polia podľa druhu (okrem obhliadky)', () => {
    for (const doc of ['zmluva', 'rezervacia', 'kupna', 'najom', 'upi', 'plnomocenstvo-prevod'] as const) {
      expect(fieldsFor(doc, { kind: 'byt' }).some((f) => f.key === 'p_unit'), doc).toBe(true);
      expect(fieldsFor(doc, { kind: 'pozemok' }).some((f) => f.key === 'p_parcel4'), doc).toBe(true);
    }
    expect(fieldsFor('obhliadka', { kind: 'byt' }).some((f) => f.key.startsWith('p_'))).toBe(false);
    expect(propertyDefs('komercne')).toEqual([]);
  });
});

describe('opis bytu v rezervácii', () => {
  const r = (t: string) => `<w:r><w:t xml:space="preserve">${t}</w:t></w:r>`;
  const xml = `<w:document xmlns:w="x"><w:body><w:p>${r('byt pozostáva z:')}</w:p><w:p>${r('2 izieb, kúpeľne, WC, balkóna a pivnice')}</w:p></w:body></w:document>`;
  const base = { model: 'express', kind: 'byt', seller: { name: 'A B', address: null, phone: null, email: null }, lv, mandate: empty, price: 1, deposit: 1, deadline: null, signPlace: null, signDate: null } as never;
  const text = (x: string) => [...x.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('|');
  it('text z formulára nahradí vzorový opis šablóny', async () => {
    const { fillReservationXml } = await import('../lib/crm/reservation');
    const out = fillReservationXml(xml, { ...(base as object), fields: { flat_desc: '3 izby, kuchyňa, kúpeľňa, balkón (5 m²)' } } as never);
    expect(text(out.xml)).toContain('3 izby, kuchyňa, kúpeľňa, balkón (5 m²)');
    expect(text(out.xml)).not.toContain('2 izieb');
    expect(out.warnings.join(' ')).not.toContain('Opis bytu');
  });
  it('bez textu ostanú bodky a upozornenie', async () => {
    const { fillReservationXml } = await import('../lib/crm/reservation');
    const out = fillReservationXml(xml, { ...(base as object), ws: { rooms: '3', floor: null } } as never);
    expect(text(out.xml)).toContain('3 izby, ....');
    expect(out.warnings.join(' ')).toContain('Opis bytu');
  });
  it('pole opisu bytu je len pri byte a berie sa z pracovného listu', () => {
    expect(fieldsFor('rezervacia', { kind: 'byt' }).some((f) => f.key === 'flat_desc')).toBe(true);
    expect(fieldsFor('rezervacia', { kind: 'dom' }).some((f) => f.key === 'flat_desc')).toBe(false);
    const rows = buildRows({ doc: 'rezervacia', todayIso: '2027-01-01', askingPrice: null, salePrice: null, areaMandate: null, areaWorksheet: null, lv, contractDue: null, brokerCity: null, sellerCount: 1, sellerNames: [], kind: 'byt', flatDesc: '3 izby, balkón (5 m²)' });
    expect(rows.find((x) => x.def.key === 'flat_desc')!.cands).toEqual([{ value: '3 izby, balkón (5 m²)', source: 'pracovny-list' }]);
  });
});

describe('počet vlastníkov, podiel a číslo domu pri pozemku', () => {
  it('pozemok má pole čísla a vlastníkov; hodnoty sa prenesú do efektívneho LV', () => {
    const keys = propertyDefs('pozemok').map((d) => d.key);
    expect(keys).toEqual(expect.arrayContaining(['p_number', 'p_owner_count', 'p_owner_share']));
    const r = applyProperty('dom', { lv: null, ws: null, mandate: {} as never }, { p_owner_count: '2', p_owner_share: '1/2' });
    expect(r.lv?.ownerCount).toBe(2);
    expect(r.lv?.ownerShare).toBe('1/2');
  });
});

describe('čiarka pred „v okrese“ po mestskej časti', () => {
  it('commonFixes ju doplní', async () => {
    const { commonFixes, polishParagraphs } = await import('../lib/crm/contract');
    const xml = '<w:p><w:r><w:t>v meste Bratislava, v mestskej časti Ružinov v okrese Bratislava II</w:t></w:r></w:p>';
    const out = polishParagraphs(xml, commonFixes('Bratislava')).xml;
    expect(out).toContain('Ružinov, v okrese');
  });
});

describe('výber klienta do strany', () => {
  it('zmaže údaje predošlého klienta, aj keď ich nový nemá', async () => {
    const { applyClientToParty } = await import('../lib/crm/doc-fields');
    const keys = ['buyer_name', 'buyer_address', 'buyer_phone', 'buyer_email', 'buyer_birth', 'buyer_rc', 'buyer_marital', 'buyer_doc', 'price'];
    const a = applyClientToParty('buyer', { name: 'Anna', address: 'A 1', phone: '1', email: 'a@a.sk', birth: '1985-05-12' }, keys, { val: { price: '100', buyer_rc: '850512/1234', buyer_marital: 'vydatá', buyer_doc: 'OP 1' }, src: {}, cands: {} });
    const b = applyClientToParty('buyer', { name: 'Firma s.r.o.', address: '', phone: '', email: '', birth: '' }, keys, { val: a.val, src: a.src, cands: a.cands });
    expect(b.val.buyer_name).toBe('Firma s.r.o.');
    for (const k of ['buyer_address', 'buyer_phone', 'buyer_email', 'buyer_birth', 'buyer_rc', 'buyer_marital', 'buyer_doc']) expect(b.val[k]).toBe('');
    expect(b.val.price).toBe('100');
    expect(b.src.buyer_birth).toBeNull();
  });
  it('byt má pole vlastníkov', () => { expect(propertyDefs('byt').map((d) => d.key)).toContain('p_owner_count'); });
});
