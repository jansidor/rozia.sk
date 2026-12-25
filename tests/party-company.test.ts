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
