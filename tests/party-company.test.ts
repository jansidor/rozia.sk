import { describe, expect, it } from 'vitest';
import { purchaseBlocks, type PurchaseData } from '../lib/crm/purchase';
import { leaseBlocks, tenantsPlural, type LeaseData } from '../lib/crm/lease';
import { companyLine, isCompany } from '../lib/crm/party-company';
import { fieldsFor } from '../lib/crm/doc-fields';

const co = { seller1_company: 'Vzor s.r.o.', seller1_ico: '12345678', seller1_seat: 'Hlavná 1, 034 01 Ružomberok', seller1_register: 'Okresný súd Žilina, oddiel Sro, vložka 1/L', seller1_rep: 'Ján Vzorový, konateľ' };
const pur = (fields: Record<string, string>): PurchaseData => ({
  kind: 'dom', sellers: [{ name: 'Mária Vzorová', address: 'x', phone: null, email: null, birthDate: null }],
  lv: null, ws: null, mandate: { lvNo: null, parcelNo: null, areaM2: null },
  price: 100000, deposit: null, payment: 'uschova', signPlace: 'Ružomberok', signDate: '1. 1. 2027', fields,
});
const txt = (d: PurchaseData) => purchaseBlocks(d).blocks.map((b) => b.text).join('\n');
const lease = (fields: Record<string, string>): LeaseData => ({
  kind: 'byt', landlords: [{ name: 'Mária Vzorová', address: 'x', phone: null, email: null, birthDate: null }], lv: null, ws: null,
  mandate: { lvNo: null, parcelNo: null, areaM2: null }, rent: 500, services: 80, deposit: 1000, start: '1. 2. 2027', end: null, signPlace: 'Ružomberok', signDate: '1. 1. 2027', fields,
});

describe('firma a SZČO ako strana', () => {
  it('companyLine: údaje firmy a zastúpenie', () => {
    const F = (k: string) => (co as Record<string, string>)[k] ?? null;
    expect(isCompany(F, 'seller1')).toBe(true);
    const l = companyLine(F, 'seller1')!;
    expect(l).toContain('Vzor s.r.o.');
    expect(l).toContain('IČO: 12345678');
    expect(l).toContain('Hlavná 1, 034 01 Ružomberok');
    expect(l).toContain('v zastúpení: Ján Vzorový, konateľ');
    expect(companyLine(() => null, 'seller1')).toBeNull();
  });
  it('kúpna: firma ako predávajúci, osoba sa nepíše', () => {
    const t = txt(pur(co));
    expect(t).toContain('Vzor s.r.o.');
    expect(t).toContain('IČO: 12345678');
    expect(t).not.toContain('Mária Vzorová');
  });
  it('kúpna: firma ako kupujúci', () => {
    const t = txt(pur({ buyer_company: 'Kupec a.s.', buyer_ico: '87654321', buyer_seat: 'Dlhá 2, Žilina' }));
    expect(t).toContain('Kupec a.s.');
    expect(t).toContain('IČO: 87654321');
  });
  it('formulár má skupinu firma pre predávajúceho aj kupujúceho', () => {
    const keys = fieldsFor('kupna', { kind: 'dom', sellerCount: 1 } as never).map((f) => f.key);
    expect(keys).toContain('seller1_company');
    expect(keys).toContain('buyer_company');
    expect(keys).toContain('buyer2_company');
  });
});

describe('nájomná: firma a druhý nájomca', () => {
  it('firma ako nájomca', () => {
    const b = leaseBlocks(lease({ tenant_company: 'Nájom s.r.o.', tenant_ico: '11112222', tenant_seat: 'Krátka 3, Martin' })).blocks.map((x) => x.text).join('\n');
    expect(b).toContain('Nájom s.r.o.');
    expect(b).toContain('IČO: 11112222');
  });
  it('dvaja nájomcovia: množné číslo', () => {
    const b = leaseBlocks(lease({ tenant_name: 'Peter Prvý', tenant2_name: 'Eva Druhá' })).blocks.map((x) => x.text).join('\n');
    expect(b).toContain('Nájomca 1:');
    expect(b).toContain('Nájomca 2:');
    expect(b).toContain('Peter Prvý');
    expect(b).toContain('Eva Druhá');
    expect(b).toContain('Nájomcovia zložia');
    expect(b).not.toContain('Nájomca zloží');
  });
  it('jeden nájomca ostáva v jednotnom čísle', () => {
    const b = leaseBlocks(lease({ tenant_name: 'Peter Prvý' })).blocks.map((x) => x.text).join('\n');
    expect(b).not.toContain('Nájomca 1:');
    expect(b).toContain('Nájomca zloží');
  });
  it('tenantsPlural mení slovesá', () => {
    expect(tenantsPlural('Nájomca zloží zábezpeku.')).toBe('Nájomcovia zložia zábezpeku.');
    expect(tenantsPlural('Okrem nájomného nájomca platí zálohy.')).toBe('Okrem nájomného nájomcovia platia zálohy.');
  });
});

import { applyClientToParty, applyIdToParty, carryInto, collectCands, isCarryKey, type Cand, type Source } from '../lib/crm/doc-fields';

describe('klient firma, fotka dokladu a prenos medzi dokumentmi', () => {
  const keys = ['buyer_name', 'buyer_birth', 'buyer_address', 'buyer_email', 'buyer_phone', 'buyer_rc', 'buyer_company', 'buyer_ico', 'buyer_seat'];
  const empty = () => ({ val: Object.fromEntries(keys.map((k) => [k, ''])) as Record<string, string>, src: {} as Record<string, Source | null>, cands: {} as Record<string, Cand[]> });
  it('firma z karty klienta ide do skupiny firma, nie do mena osoby', () => {
    const r = applyClientToParty('buyer', { name: 'Kupec s.r.o.', address: 'Dlhá 2, Žilina', phone: '0911', email: 'k@example.sk', birth: '', company: true, ico: '87654321' }, keys, empty());
    expect(r.val.buyer_company).toBe('Kupec s.r.o.');
    expect(r.val.buyer_ico).toBe('87654321');
    expect(r.val.buyer_seat).toBe('Dlhá 2, Žilina');
    expect(r.val.buyer_name).toBe('');
  });
  it('fotka občianskeho vyplní len meno, adresu a dátum, ostatné nechá', () => {
    const st = empty(); st.val.buyer_phone = '0900';
    const r = applyIdToParty('buyer', { full_name: 'Ján Kupujúci', address: 'Dlhá 2, 010 01 Žilina', birth_date: '1985-03-03' }, keys, st);
    expect(r.n).toBe(3);
    expect(r.val.buyer_phone).toBe('0900');
    expect(r.src.buyer_name).toBe('doklad');
    expect(r.val.buyer_rc).toBe('');
  });
  it('prenos: prázdne pole sa vyplní, sumy a vlastné nastavenia dokumentu nie', () => {
    const defs = [{ key: 'buyer_name', kind: 'text' as const }, { key: 'price', kind: 'money' as const }, { key: 'payment', kind: 'choice' as const }];
    const r = carryInto({ buyer_name: 'Ján', price: '100', payment: 'uver' }, defs, { val: { price: '90' }, src: { price: 'nabor' }, cands: { price: [{ value: '90', source: 'nabor' }] } });
    expect(r?.val.buyer_name).toBe('Ján');
    expect(r?.src.buyer_name).toBe('predosly');
    expect(r?.val.price).toBe('90');
    expect(r?.val.payment).toBeUndefined();
    expect(isCarryKey('payment')).toBe(false);
  });
  it('prenos: rozpor s údajom z iného zdroja sa nechá vybrať', () => {
    const r = carryInto({ buyer_address: 'Nová 1' }, [{ key: 'buyer_address', kind: 'text' }], { val: { buyer_address: 'Stará 2' }, src: { buyer_address: 'klient' }, cands: { buyer_address: [{ value: 'Stará 2', source: 'klient' }] } });
    expect(r?.val.buyer_address).toBe('');
    expect(r?.cands.buyer_address).toHaveLength(2);
  });
  it('klient náboru je firma: kandidáti na predávajúceho', () => {
    const c = collectCands({ doc: 'kupna', todayIso: '2027-01-01', askingPrice: null, salePrice: null, areaMandate: null, areaWorksheet: null, lv: null, contractDue: null, brokerCity: null, sellerCount: 1, sellerNames: [], sellerCompany: { name: 'Vzor s.r.o.', ico: '12345678', seat: 'Hlavná 1' } });
    expect(c.seller1_company?.[0]?.value).toBe('Vzor s.r.o.');
    expect(c.seller1_ico?.[0]?.value).toBe('12345678');
  });
});
