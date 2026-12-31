import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  MAX_SHARE, TOP_TIER_FROM, brokerSummary, commissionShare, gciBefore, paidInYear, parseAmount, parseCommissionForm, splitCommission, suggestGross,
  type CommissionRow,
} from '../lib/crm/commission';

const row = (closed: string, gross: number, extra: Partial<CommissionRow> = {}): CommissionRow => ({
  mandate_id: closed, broker_id: 'b', closed_at: closed, sale_price: null, gross, gci_12m: 0, share: 0.6,
  broker_amount: gross * 0.6, company_amount: gross * 0.4, status: 'schvalena', paid_at: null, note: null, ...extra,
});

describe('provízie – pásma', () => {
  it('pod 20 000 € 60 %, od 20 000 € 70 %, nikdy viac', () => {
    expect(commissionShare(0)).toBe(0.6);
    expect(commissionShare(19_999.99)).toBe(0.6);
    expect(commissionShare(20_000)).toBe(0.7);
    expect(commissionShare(5_000_000)).toBe(0.7);
    expect(commissionShare(-10)).toBe(0.6);
    expect(MAX_SHARE).toBe(0.7);
    expect(TOP_TIER_FROM).toBe(20_000);
  });
  it('staré pásmo v migrácii 0018 sedí', () => {
    const sql = readFileSync('supabase/migrations/0018_commissions.sql', 'utf8');
    expect(sql).toContain(`when coalesce(p_gci_12m, 0) < ${TOP_TIER_FROM} then 0.60 else 0.70`);
    expect(sql).toContain('share <= 0.70');
    expect(sql).toContain("interval '365 days'");
  });
});

describe('provízie – výpočet', () => {
  it('rozdelí na centy, súčet sedí', () => {
    expect(splitCommission(4500, 0.6)).toEqual({ broker: 2700, company: 1800 });
    const s = splitCommission(3333.33, 0.7);
    expect(s.broker).toBe(2333.33);
    expect(s.broker + s.company).toBeCloseTo(3333.33, 2);
  });
  it('okno 365 dní pred obchodom', () => {
    const at = new Date('2026-12-01T10:00:00Z');
    const rows = [row('2026-11-30T10:00:00Z', 10_000), row('2025-12-01T10:00:00Z', 5_000), row('2025-11-30T09:00:00Z', 7_000), row('2026-12-01T10:00:00Z', 1_000)];
    expect(gciBefore(rows, at)).toBe(15_000);
  });
  it('súhrn makléra', () => {
    const now = new Date('2026-12-05T12:00:00Z');
    const rows = [
      row('2026-06-01T10:00:00Z', 12_000, { broker_amount: 7200, status: 'vyplatena', paid_at: '2026-06-20T10:00:00Z' }),
      row('2026-11-01T10:00:00Z', 9_000, { broker_amount: 5400 }),
    ];
    const s = brokerSummary(rows, now);
    expect(s.gci12m).toBe(21_000);
    expect(s.shareNow).toBe(0.7);
    expect(s.toTopTier).toBe(0);
    expect(s.unpaid).toBe(5400);
    expect(s.paidThisYear).toBe(7200);
    expect(brokerSummary([], now)).toMatchObject({ gci12m: 0, shareNow: 0.6, toTopTier: 20_000 });
  });
  it('návrh provízie z náboru', () => {
    expect(suggestGross(150_000, 3)).toBe(4500);
    expect(suggestGross(99_900, 2.5)).toBe(2497.5);
    expect(suggestGross(null, 3)).toBeNull();
    expect(suggestGross(100_000, 0)).toBeNull();
  });
});

describe('provízie – formulár', () => {
  it('sumy v slovenskom zápise', () => {
    expect(parseAmount('120 000')).toBe(120_000);
    expect(parseAmount('4 500,50 €')).toBe(4500.5);
    expect(parseAmount('4500.5')).toBe(4500.5);
    expect(parseAmount('')).toBeNull();
    expect(parseAmount('1,234')).toBeNaN();
    expect(parseAmount('abc')).toBeNaN();
  });
  it('kontrola', () => {
    expect(parseCommissionForm('150 000', '4 500', ' ')).toEqual({ ok: true, salePrice: 150_000, gross: 4500, note: null });
    expect(parseCommissionForm('', '4500', 'x')).toEqual({ ok: true, salePrice: null, gross: 4500, note: 'x' });
    expect(parseCommissionForm('150000', '', '')).toEqual({ ok: false, error: 'Zadajte hrubú províziu' });
    expect(parseCommissionForm('150000', '0', '')).toEqual({ ok: false, error: 'Zadajte hrubú províziu' });
    expect(parseCommissionForm('-1', '100', '')).toEqual({ ok: false, error: 'Skontrolujte predajnú cenu' });
    expect(parseCommissionForm('abc', '100', '')).toEqual({ ok: false, error: 'Skontrolujte predajnú cenu' });
    expect(parseCommissionForm('1000', '4500', '')).toEqual({ ok: false, error: 'Provízia je vyššia ako predajná cena' });
    expect(parseCommissionForm('', '100', 'x'.repeat(501))).toEqual({ ok: false, error: 'Poznámka je príliš dlhá' });
  });
});

describe('vyplatené v roku (časová zóna Bratislavy)', () => {
  const row = (paid_at: string) => ({ status: 'vyplatena' as const, paid_at, broker_amount: 100 });
  it('výplata 1. 1. o 00:30 miestneho času (31. 12. 23:30 UTC) patrí do nového roka', () => {
    const now = new Date('2027-01-01T00:40:00+01:00');
    expect(paidInYear([row('2027-01-01T00:30:00+01:00')], now)).toBe(100);
    expect(paidInYear([row('2026-12-31T23:30:00+01:00')], now)).toBe(0);
  });
  it('nezapočíta nevyplatené ani riadky bez dátumu', () => {
    const now = new Date('2026-06-01T10:00:00Z');
    expect(paidInYear([{ status: 'schvalena', paid_at: '2026-05-01T10:00:00Z', broker_amount: 5 }, { status: 'vyplatena', paid_at: null, broker_amount: 7 }], now)).toBe(0);
  });
});
