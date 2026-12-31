import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { readFileSync as _rf, existsSync } from 'node:fs';
import { strFromU8, unzipSync } from 'fflate';
import { fillReservationDocx, fillHandoverDocx } from '../lib/crm/reservation';
import { purchaseBlocks, type PurchaseData } from '../lib/crm/purchase';
import { leaseBlocks } from '../lib/crm/lease';
import { extraBlocks } from '../lib/crm/extra-docs';
import { buildRows, collectCands, defaultValue, fieldsFor, isConflict, readFormFields, sanitizeVoiceFields, voiceKeys, type FieldCtx } from '../lib/crm/doc-fields';
import { contractPrompt, CONTRACT_SYSTEM } from '../lib/crm/voice';
import { toStoredLv, type LvData } from '../lib/crm/lv';
import { parseStoredLv } from '../lib/crm/lv-stored';

// Vymyslené prípady.
const byt = { lvNo: '1500', district: 'Ružomberok', municipality: 'RUŽOMBEROK', cadastralArea: 'Ružomberok', parcels: [{ register: 'C' as const, number: '10/3', areaM2: 400, kind: 'Zastavané plochy a nádvoria' }], buildings: [{ supisne: '12', parcel: '10/3', description: 'bytový dom' }], units: [{ entrance: '2', floor: '3', number: '15', commonShare: '3200/100000' }], ownerShare: '1/1', ownerCount: 1 };
const P = (name: string) => ({ name, address: 'Hlavná 1, Ružomberok', phone: null, email: null, birthDate: '1. 1. 1980' });
const text = (b: { text: string }[]) => b.map((x) => x.text).join('\n');
const ctx = (over: Partial<FieldCtx> = {}): FieldCtx => ({ doc: 'kupna', todayIso: '2026-12-24', askingPrice: 120000, salePrice: null, areaMandate: 64.5, areaWorksheet: 64.5, lv: byt, contractDue: null, brokerCity: 'Ružomberok', sellerCount: 1, sellerNames: ['Eva Vzorová'], ...over });
const pur = (fields: Record<string, string>, over: Partial<PurchaseData> = {}) => purchaseBlocks({ kind: 'byt', sellers: [P('Eva Vzorová')], lv: byt, ws: null, mandate: { lvNo: null, parcelNo: null, areaM2: 64.5 }, price: 120000, deposit: 5000, payment: 'uschova', signPlace: 'Ružomberok', signDate: '24. 12. 2026', fields, ...over });

describe('zdroje a konflikty', () => {
  it('rovnaká cena z náboru a obchodu nie je konflikt, rôzna áno (pole ostane prázdne)', () => {
    const ok = buildRows(ctx({ salePrice: 120000 })).find((r) => r.def.key === 'price')!;
    expect(isConflict(ok)).toBe(false);
    expect(defaultValue(ok)).toBe('120000');
    const bad = buildRows(ctx({ salePrice: 115000 })).find((r) => r.def.key === 'price')!;
    expect(isConflict(bad)).toBe(true);
    expect(defaultValue(bad)).toBe('');
    expect(bad.cands.map((c) => c.source)).toEqual(['nabor', 'obchod']);
  });
  it('výmera z náboru a pracovného listu: líšia sa → konflikt', () => {
    const r = buildRows(ctx({ areaWorksheet: 62 })).find((x) => x.def.key === 'area')!;
    expect(isConflict(r)).toBe(true);
    expect(r.cands.map((c) => c.source)).toEqual(['nabor', 'pracovny-list']);
  });
  it('ťarchy z LV: uložené „nič“ → žiadne (LV); chýba kľúč → bez kandidáta; zoznam → text', () => {
    expect(collectCands(ctx({ lv: { ...byt, encumbrances: [] } })).encumbrances).toEqual([{ value: 'žiadne', source: 'lv' }]);
    expect(collectCands(ctx()).encumbrances).toBeUndefined();
    expect(collectCands(ctx({ lv: { ...byt, encumbrances: ['Záložné právo v prospech banky X'] } })).encumbrances![0]!.value).toContain('Záložné právo');
  });
  it('miesto podpisu z LV, dátum dnes, alebo termín z obchodu', () => {
    expect(collectCands(ctx()).sign_place).toEqual([{ value: 'Ružomberku', source: 'lv' }]);
    expect(collectCands(ctx()).sign_date).toEqual([{ value: '2026-12-24', source: 'predvolene' }]);
    expect(collectCands(ctx({ contractDue: '2027-01-15' })).sign_date).toEqual([{ value: '2027-01-15', source: 'obchod' }]);
  });
  it('rodné čísla nemajú žiadneho kandidáta a nie sú v hlase', () => {
    const rows = buildRows(ctx({ sellerCount: 2 }));
    const rc = rows.filter((r) => r.def.key.endsWith('_rc'));
    expect(rc.length).toBe(4);
    expect(rc.every((r) => r.def.sensitive && r.cands.length === 0)).toBe(true);
    for (const d of ['kupna', 'najom', 'plnomocenstvo-energie', 'plnomocenstvo-prevod', 'obhliadka', 'upi'] as const) {
      const keys = voiceKeys(d, { sellerCount: 2 });
      expect(keys.filter((k) => /_rc$|_doc$|iban/i.test(k))).toEqual([]);
    }
  });
});

describe('hlas: kontrola odpovede modelu', () => {
  it('prepustí platné hodnoty, zahodí citlivé, neplatné a neznáme', () => {
    const out = sanitizeVoiceFields('kupna', {
      buyer_name: 'Ján Kupujúci', buyer_rc: '800101/1234', seller_iban: 'SK1234567890123456789012', price: '118 500,50', payment: 'uver', bank: 'Banka X',
      loan_amount: '90000', own_funds_deadline: '2027-02-10', loan_proof_deadline: '31.12.2026', loan_withdraw_days: '30', filing_days: 'veľa', fee: 'nikto',
      buyer_phone: '0900 123 456', hack: 'x', escrow_agent: 'Advokát 800101/1234',
    });
    expect(out).toMatchObject({ buyer_name: 'Ján Kupujúci', price: '118500,50', payment: 'uver', bank: 'Banka X', loan_amount: '90000', own_funds_deadline: '2027-02-10', loan_withdraw_days: '30' });
    expect(out.buyer_rc).toBeUndefined();
    expect(out.seller_iban).toBeUndefined();
    expect(out.loan_proof_deadline).toBeUndefined();
    expect(out.filing_days).toBeUndefined();
    expect(out.fee).toBeUndefined();
    expect(out.hack).toBeUndefined();
    expect(out.escrow_agent).toBeUndefined();
    expect(out.buyer_phone).toBeUndefined();
  });
  it('nejasný prepis (prázdne hodnoty) nevyplní nič', () => {
    expect(sanitizeVoiceFields('kupna', { buyer_name: '', price: 'asi nejaká cena', escrow_deadline: '2027-02-30' })).toEqual({});
    expect(sanitizeVoiceFields('kupna', null)).toEqual({});
  });
  it('zadanie pre model zakazuje rodné čísla a IBAN a neponúka citlivé polia', () => {
    expect(CONTRACT_SYSTEM).toMatch(/NIKDY neuvádzaj rodné čísla/);
    const prompt = contractPrompt(fieldsFor('kupna', { sellerCount: 1 }).filter((f) => f.voice && !f.sensitive), 'text', '2026-12-24');
    expect(prompt).not.toMatch(/buyer_rc|seller1_rc|seller_iban/);
    expect(prompt).toContain('buyer_name');
  });
  it('čas obhliadky a výber voľby', () => {
    expect(sanitizeVoiceFields('obhliadka', { view_time: '14.30', interest: 'najom', view_date: '2026-12-28', visitor_name: 'Ivan Záujemca' })).toEqual({ view_time: '14:30', interest: 'najom', view_date: '2026-12-28', visitor_name: 'Ivan Záujemca' });
  });
});

describe('formulár: čítanie hodnôt', () => {
  const get = (m: Record<string, string>) => (n: string) => m[n] ?? null;
  it('dátumy na d. m. rrrr, skryté polia pri inej úhrade zahodí', () => {
    const f = readFormFields('kupna', get({ f_payment: 'uschova', f_escrow_deadline: '2027-02-10', f_seller_iban: 'SK00', f_bank: 'X', f_price: '120 000', f_sign_date: '2026-12-24', f_deposit: 'abc' }));
    expect(f).toMatchObject({ payment: 'uschova', escrow_deadline: '10. 2. 2027', price: '120000', sign_date: '24. 12. 2026' });
    expect(f.seller_iban).toBe('SK00');
    expect(f.bank).toBeUndefined();
    expect(f.deposit).toBeUndefined();
  });
});

describe('generátory s hodnotami z formulára', () => {
  const full = { buyer_name: 'Ján Kupujúci', buyer_birth: '2. 3. 1985', buyer_rc: '850302/0001', buyer_citizenship: 'slovenská', buyer_marital: 'ženatý', buyer_address: 'Dlhá 5, Martin', buyer_email: 'jan@example.test', buyer_phone: '0900111222', seller1_rc: '800101/1234', seller1_citizenship: 'slovenská', seller1_marital: 'vydatá', encumbrances: 'žiadne', reservation_date: '1. 12. 2026', escrow_agent: 'JUDr. Vzorový, advokát', escrow_deadline: '10. 2. 2027', filing_by: 'kupujuci', filing_days: '5', handover_days: '7', copies: '4' };
  it('kúpna zmluva: všetko vyplnené, nič neostane v zozname ručne okrem nenahraditeľného', () => {
    const r = pur(full);
    const t = text(r.blocks);
    for (const x of ['Ján Kupujúci', '850302/0001', '800101/1234', 'JUDr. Vzorový', '10. 2. 2027', '1. 12. 2026', 'ženatý', 'vydatá', '7 dní']) expect(t).toContain(x);
    expect(r.manual).not.toContain('ťarchy z časti C LV');
    expect(r.manual.join('|')).not.toMatch(/kupujúci|rodné/);
    expect(t).not.toMatch(/rodné číslo: \.{5,}/);
  });
  it('ťarchy: „žiadne“ a zoznam sa líšia vetou, chýbajúce ostane bodkované', () => {
    const none = text(pur({ ...full, encumbrances: 'žiadne' }).blocks);
    const some = text(pur({ ...full, encumbrances: 'Záložné právo banky X' }).blocks);
    expect(some).toContain('okrem týchto: Záložné právo banky X');
    expect(none).not.toContain('okrem týchto');
    const miss = pur({ ...full, encumbrances: '' });
    expect(miss.manual).toContain('ťarchy z časti C LV');
  });
  it('bez hodnôt ostáva všetko bodkované a v zozname ručne', () => {
    const r = pur({});
    expect(r.manual).toEqual(expect.arrayContaining(['ťarchy z časti C LV']));
    expect(text(r.blocks)).toMatch(/rodné číslo: \.{5,}/);
  });
  it('nájomná zmluva s nájomcom a IBAN', () => {
    const r = leaseBlocks({ kind: 'byt', landlords: [P('Eva Vzorová')], lv: byt, ws: null, mandate: { lvNo: null, parcelNo: null, areaM2: 52 }, rent: 650, services: 90, deposit: 1300, start: '1. 2. 2027', end: null, signPlace: 'Ružomberok', signDate: '24. 12. 2026', fields: { tenant_name: 'Mária Nájomníčka', tenant_rc: '900505/1111', lessor_iban: 'SK3112000000198742637541', pay_day: '5', notice_months: '3', smoking: 'zakazane', encumbrances: 'žiadne', copies: '2' } });
    const t = text(r.blocks);
    for (const x of ['Mária Nájomníčka', '900505/1111', 'SK3112000000198742637541', 'do 5. dňa', 'Výpovedná doba je 3 mesiace', 'zakázané']) expect(t).toContain(x);
    expect(t).not.toMatch(/okrem|s výnimkou: \.\./);
  });
  it('plnomocenstvo: splnomocnenec, doklady a dodávatelia', () => {
    const e = extraBlocks({ doc: 'plnomocenstvo-energie', kind: 'byt', seller: P('Eva Vzorová'), lv: byt, mandate: { lvNo: null, parcelNo: null, areaM2: null }, address: null, signPlace: 'Ružomberok', signDate: '24. 12. 2026', fields: { agent_name: 'Ján Kupujúci', agent_birth: '2. 3. 1985', agent_address: 'Dlhá 5, Martin', agent_doc: 'OP AB123456', seller1_rc: '800101/1234', seller1_citizenship: 'slovenská', seller1_doc: 'OP CD654321', supplier_water: 'Vodárne X', manager_name: 'Správca s.r.o.', transfer_date: '15. 1. 2027' } });
    const t = text(e.blocks);
    for (const x of ['Ján Kupujúci', 'OP AB123456', '800101/1234', 'OP CD654321', 'Vodárne X', 'Správca s.r.o.', '15. 1. 2027']) expect(t).toContain(x);
  });
  it('obhliadka: záujemca a čas, voľba záujmu', () => {
    const e = extraBlocks({ doc: 'obhliadka', kind: 'byt', seller: P('Eva Vzorová'), lv: byt, mandate: { lvNo: null, parcelNo: null, areaM2: 64 }, address: null, signPlace: 'Ružomberok', signDate: '24. 12. 2026', fields: { visitor_name: 'Ivan Záujemca', view_time: '14:30', interest: 'kupa', view_date: '28. 12. 2026' } });
    const t = text(e.blocks);
    expect(t).toContain('Ivan Záujemca');
    expect(t).toContain('28. 12. 2026 o 14:30 hod.');
    expect(t).toContain('☒ kúpu');
  });
});

describe('ťarchy v LV a migrácia 0083', () => {
  const lvFull = (encumbrances: string[]): LvData => ({
    lvNo: '1500', district: 'Ružomberok', municipality: 'RUŽOMBEROK', cadastralArea: 'Ružomberok', parcels: [], buildings: [], units: [], owners: [{ name: 'Eva Vzorová', share: '1/1' } as never], encumbrances, hasPlomba: false, warnings: [],
  } as unknown as LvData);
  it('ukladá sa a prežije overenie, rodné číslo veriteľa sa vymaže', () => {
    const s = toStoredLv(lvFull(['Záložné právo v prospech Banky X, veriteľ 800101/1234']));
    expect(s.encumbrances).toEqual(['Záložné právo v prospech Banky X, veriteľ']);
    expect(parseStoredLv(JSON.stringify(s))?.encumbrances).toHaveLength(1);
    expect(parseStoredLv(JSON.stringify(toStoredLv(lvFull([]))))?.encumbrances).toEqual([]);
  });
  it('SQL povolí pole a ponechá kontrolu rodných čísel', () => {
    const sql = readFileSync('supabase/migrations/0083_lv_encumbrances.sql', 'utf8');
    expect(sql).toContain("'asOfByLv', 'encumbrances')");
    expect(sql).toContain("jsonb_array_length(p -> 'encumbrances') > 12");
    expect(sql).toContain('Rodné číslo');
    expect(sql).toContain("'ownerCount'");
  });
});

describe('nálezy zo skúšky na stagingu', () => {
  const g = (m: Record<string, string>) => (n: string) => m[n] ?? null;
  it('dátum narodenia pred rokom 2000 sa neprehodí (kupujúci, nájomca, hlas)', () => {
    expect(readFormFields('kupna', g({ f_buyer_birth: '1985-05-05' }), { sellerCount: 1 }).buyer_birth).toBe('5. 5. 1985');
    expect(readFormFields('najom', g({ f_tenant_birth: '1962-01-31' }), { sellerCount: 1 }).tenant_birth).toBe('31. 1. 1962');
    expect(sanitizeVoiceFields('kupna', { buyer_birth: '1985-05-05' }).buyer_birth).toBe('1985-05-05');
  });
  it('dlhé ťarchy sa neusekávajú na 200 znakoch', () => {
    const enc = Array.from({ length: 6 }, (_, i) => `Záložné právo č. ${i + 1} v prospech Banky ${'X'.repeat(80)}`).join('; ');
    expect(enc.length).toBeGreaterThan(400);
    expect(readFormFields('kupna', g({ f_encumbrances: enc }), { sellerCount: 1 }).encumbrances).toBe(enc);
    expect(sanitizeVoiceFields('kupna', { encumbrances: enc }).encumbrances).toBe(enc);
  });
  it('poschodie: rozpor LV a pracovného listu sa nerieši potichu', () => {
    const rows = buildRows(ctx({ kind: 'byt', floorLv: '1', floorWorksheet: '2' }));
    const fl = rows.find((r) => r.def.key === 'floor')!;
    expect(isConflict(fl)).toBe(true);
    expect(fl.cands.map((c) => c.source)).toEqual(['lv', 'pracovny-list']);
    expect(isConflict(buildRows(ctx({ kind: 'byt', floorLv: '2', floorWorksheet: '2' })).find((r) => r.def.key === 'floor')!)).toBe(false);
  });
  it('termín kúpnej zmluvy z obchodu sa nepoužije ako dátum podpisu iných dokumentov', () => {
    for (const doc of ['obhliadka', 'plnomocenstvo-energie', 'plnomocenstvo-prevod', 'upi', 'najom'] as const)
      expect(collectCands(ctx({ doc, contractDue: '2027-02-15' })).sign_date).toEqual([{ value: '2026-12-24', source: 'predvolene' }]);
    expect(collectCands(ctx({ doc: 'kupna', contractDue: '2027-02-15' })).sign_date).toEqual([{ value: '2027-02-15', source: 'obchod' }]);
  });
  it('splnomocnenec má rodné číslo (citlivé) a štátnu príslušnosť, rovnopisy majú predvolenú hodnotu', () => {
    const keys = fieldsFor('plnomocenstvo-prevod', { sellerCount: 1 }).map((f) => f.key);
    expect(keys).toEqual(expect.arrayContaining(['agent_rc', 'agent_citizenship']));
    expect(fieldsFor('plnomocenstvo-prevod').find((f) => f.key === 'agent_rc')!.sensitive).toBe(true);
    expect(collectCands(ctx()).copies).toEqual([{ value: '4', source: 'predvolene' }]);
    const e = extraBlocks({ doc: 'plnomocenstvo-prevod', kind: 'byt', seller: P('Eva Vzorová'), lv: byt, mandate: { lvNo: null, parcelNo: null, areaM2: null }, address: null, signPlace: null, signDate: null, fields: { agent_name: 'Ján K', agent_rc: '850302/0001', agent_citizenship: 'slovenská' } });
    expect(text(e.blocks)).toContain('850302/0001');
  });
});

const SAB = '/mnt/project-files/rozia/sablony-import/';
const wtext = (b: Uint8Array) => strFromU8(unzipSync(b)['word/document.xml']!).replace(/<\/w:p>/g, '\n').replace(/<[^>]*>/g, '');
const seller = { name: 'Eva Vzorová', address: 'Hlavná 1, Ružomberok', phone: '+421 900 000 000', email: 'eva@example.test', birthDate: '1. 1. 1980' };
const FLD = { buyer_name: 'Ján Kupujúci', buyer_birth: '2. 3. 1985', buyer_rc: '850302/0001', buyer_address: 'Dlhá 5, Martin', buyer_marital: 'ženatý', buyer_email: 'jan@example.test', buyer_phone: '0900111222', seller1_rc: '800101/1234', seller1_marital: 'vydatá', encumbrances: 'žiadne', manager_name: 'Správca s.r.o.', notary_name: 'JUDr. Notár' };
const resv = (model: 'express' | 'trojdohoda', file: string, fields: Record<string, string>) => fillReservationDocx(new Uint8Array(_rf(SAB + 'Rezervácia nehnuteľnosti/' + file)), { model, kind: 'byt', seller, lv: byt, mandate: { lvNo: null, parcelNo: null, areaM2: 64.5 }, price: 120000, deposit: 3000, deadline: '31. 5. 2027', signPlace: 'Ružomberku', signDate: '24. 12. 2026', fields });

describe.skipIf(!existsSync(SAB))('šablóny firmy s hodnotami z formulára', () => {
  it.each([['express', 'Rezervacna-dohoda-byt-express_v2.3.docx'], ['trojdohoda', 'rezervacna_trojdohoda_byt_v2.5.docx']] as const)('rezervácia %s: kupujúci, rodné čísla, stav, ťarchy, správca', (model, file) => {
    const t = wtext(resv(model, file, FLD).bytes);
    for (const x of ['Ján Kupujúci', '850302/0001', '800101/1234', 'ženatý', 'vydatá', 'Dlhá 5, Martin', 'žiadne', 'Správca s.r.o.', 'jan@example.test']) expect(t).toContain(x);
    if (model === 'trojdohoda') expect(t).toContain('JUDr. Notár');
  });
  it('rezervácia bez hodnôt: kupujúci ostáva prázdny a upozornenie ostane', () => {
    const r = resv('express', 'Rezervacna-dohoda-byt-express_v2.3.docx', {});
    expect(wtext(r.bytes)).not.toContain('Ján Kupujúci');
    expect(r.warnings.join(' ')).toContain('Údaje kupujúceho doplňte ručne');
    expect(r.warnings.join(' ')).toContain('Rodné číslo predávajúceho doplňte ručne');
  });
  it('preberací protokol: kupujúci, stavy meračov, kľúče, poznámky', () => {
    const r = fillHandoverDocx(new Uint8Array(_rf(SAB + 'Protokolárne odovzdanie po predaji/preberaci_protokol_predaj.docx')), { seller, lv: byt, kind: 'byt', mandate: { lvNo: null, parcelNo: null, areaM2: null }, address: null, signPlace: 'Ružomberku', signDate: '24. 12. 2026', fields: { buyer_name: 'Ján Kupujúci', meter_electricity: '12345', meter_gas: '678', keys_main: '3', keys_mailbox: '2', notes: 'Bez závad' } });
    const t = wtext(r.bytes);
    for (const x of ['Kupujúci: Ján Kupujúci', '12345', '678', 'Bez závad']) expect(t).toContain(x);
    expect(t).toMatch(/Od bytu\n3\n/);
  });
});

describe('katalóg: sprostredkovanie, rezervácia, protokol', () => {
  it('zmluva o sprostredkovaní: provízia z náboru, cena, predvolené voľby', () => {
    const rows = buildRows(ctx({ doc: 'zmluva', commissionPct: 3.5, transaction: 'predaj' }));
    expect(rows.find((r) => r.def.key === 'commission_pct')!.cands).toEqual([{ value: '3,5', source: 'nabor' }]);
    expect(rows.find((r) => r.def.key === 'price')!.def.label).toContain('cena');
    expect(defaultValue(rows.find((r) => r.def.key === 'kind')!)).toBe('exkluzivna');
  });
  it('rezervácia: notár len pri trojdohode, rodné čísla bez kandidátov, hlas ich zahodí', () => {
    const rows = buildRows(ctx({ doc: 'rezervacia' }));
    expect(rows.find((r) => r.def.key === 'notary_name')!.def.when).toEqual({ key: 'model', in: ['trojdohoda'] });
    expect(sanitizeVoiceFields('rezervacia', { buyer_name: 'Ján Kupujúci', buyer_rc: '850302/0001', deposit: '3000', deadline: '2027-05-31', model: 'trojdohoda' })).toEqual({ buyer_name: 'Ján Kupujúci', deposit: '3000', deadline: '2027-05-31', model: 'trojdohoda' });
  });
  it('protokol: stavy a kľúče z hlasu, poznámky', () => {
    expect(sanitizeVoiceFields('protokol', { meter_gas: '678', keys_main: '3', notes: 'Bez závad', meter_electricity: '1234567890123' })).toEqual({ meter_gas: '678', keys_main: '3', notes: 'Bez závad' });
  });
  it('formulár rezervácie: dátum a notár podľa druhu', () => {
    const g = (m: Record<string, string>) => (n: string) => m[n] ?? null;
    const f = readFormFields('rezervacia', g({ f_model: 'express', f_notary_name: 'X', f_deadline: '2027-05-31' }), { sellerCount: 1 });
    expect(f.notary_name).toBeUndefined();
    expect(f.deadline).toBe('31. 5. 2027');
  });
});
