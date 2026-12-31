import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCsv } from '../scripts/lib/najbyvanie-clients.mjs';
import { analyzeLegacyDeals, buildLegacyDealsSql, dealKind } from '../scripts/lib/najbyvanie-legacy-deals.mjs';

const FIX = join(import.meta.dirname, 'fixtures', 'crm1');
const load = (f) => parseCsv(readFileSync(join(FIX, f), 'utf8'));
const run = (extra = {}) => analyzeLegacyDeals({ transactions: load('transactions.csv'), types: load('transactions_types.csv'), users: load('users.csv'), properties: load('n_properties.csv'), ...extra });

describe('ukončené obchody z originálu', () => {
  it('typy obchodu', () => {
    expect([dealKind('Provízia'), dealKind('Mentorstvo'), dealKind('Bonus pobočky'), dealKind('Bonus regiónu'), dealKind('Iné')]).toEqual(['provizia', 'mentorstvo', 'bonus_pobocky', 'bonus_regionu', 'ine']);
  });
  it('preberá len uzavreté s makléra v Rozii', () => {
    const { records, report } = run();
    expect(report).toMatchObject({ rows_total: 6, open_skipped: 1, skipped_no_broker: 1, to_import: 4 });
    expect(report.by_kind).toEqual({ provizia: 2, mentorstvo: 1, bonus_regionu: 1 });
    expect(report.sale_count_by_broker).toEqual({ 'makler.a@priklad.invalid': 1, 'makler.b@priklad.invalid': 0.5 });
    expect(records[0]).toMatchObject({ source_id: '1', property_source_id: '301', kind: 'provizia', amount: '1000.00', closed_at: '2026-12-15', sale_count: '1.0', share: '0.4000' });
  });
  it('chýbajúce stĺpce so sumou sa ohlásia', () => {
    const t = load('transactions.csv'); t.columns = t.columns.filter((c) => c !== 'netto_reward');
    expect(analyzeLegacyDeals({ transactions: t }).report.missing_columns).toEqual(['netto_reward']);
  });
  it('SQL je idempotentný, nič neoznačuje ako vyplatené a vracia sa podľa dávky', () => {
    const sql = buildLegacyDealsSql(run().records, { batchId: '11111111-2222-3333-4444-555555555555' });
    expect(sql).toContain('on conflict (source, source_id) do nothing');
    expect(sql).not.toMatch(/vyplat/);
    expect(sql).toContain("delete from legacy_deals where source = 'najbyvanie-crm1' and import_batch_id = '11111111-2222-3333-4444-555555555555'");
    expect(() => buildLegacyDealsSql([], { batchId: 'zle' })).toThrow();
  });
});
