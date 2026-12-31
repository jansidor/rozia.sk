import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCsv } from '../scripts/lib/najbyvanie-clients.mjs';
import { analyzeOriginalProperties, buildOriginalMandatesSql, originalStatus } from '../scripts/lib/najbyvanie-original.mjs';

const FIX = join(import.meta.dirname, 'fixtures', 'crm1');
const load = (f) => parseCsv(readFileSync(join(FIX, f), 'utf8'));
const run = (extra = {}) => analyzeOriginalProperties({
  properties: load('n_properties.csv'), propertyClients: load('property_clients.csv'), clients: load('clients.csv'), users: load('users.csv'),
  categories: load('n_categories.csv'), subcategories: load('n_subcategories.csv'), actions: load('n_actions.csv'), statuses: load('n_statuses.csv'), ...extra,
});

describe('nehnuteľnosti z originálu', () => {
  it('prevod stavov: predané a zrušené idú do archívu', () => {
    expect(originalStatus('Aktívna').status).toBe('aktivny');
    expect(originalStatus('Rezervované').status).toBe('aktivny');
    expect(originalStatus('Predané')).toEqual({ status: 'archiv', reason: 'Predané alebo prenajaté v starom CRM' });
    expect(originalStatus('Prenajatá').status).toBe('archiv');
    expect(originalStatus('Zrušené').reason).toMatch(/Zrušené/);
  });
  it('počty, zástupný majiteľ a preskočenia', () => {
    const { records, report } = run();
    expect(report).toMatchObject({ rows_total: 5, skipped_deleted: 1, skipped_no_broker: 1, to_import: 3, with_owner: 1, owner_placeholder: 2 });
    expect(report.by_status).toEqual({ aktivny: 1, archiv: 2 });
    expect(records.find((r) => r.source_id === '301')).toMatchObject({ owner_phone: '+421900000099', status: 'aktivny', transaction: 'predaj', property_type: 'byty' });
    expect(records.find((r) => r.source_id === '302')).toMatchObject({ owner_phone: null, status: 'archiv' });
    expect(records.find((r) => r.source_id === '305')).toMatchObject({ transaction: 'prenajom', asking_price: null });
  });
  it('predané len v názve ide do archívu a TEST sa vynechá', () => {
    const props = { rows: [
      { id: '1', agent_id: '2', title: 'PREDANÉ - Dom', action: '1', status: '1', price: '1' },
      { id: '2', agent_id: '2', title: 'Predaj bytu', action: '1', status: '1', price: '1' },
      { id: '3', agent_id: '2', title: 'TEST : byt - clone', action: '1', status: '1', price: '1' },
    ] };
    const { records, report } = analyzeOriginalProperties({ properties: props, users: load('users.csv'), actions: load('n_actions.csv'), statuses: load('n_statuses.csv') });
    expect(records.map((r) => [r.source_id, r.status])).toEqual([['1', 'archiv'], ['2', 'aktivny']]);
    expect(report).toMatchObject({ skipped_test: 1, archived_by_title: 1 });
  });
  it('alias zmapuje makléra, ktorý v Rozii má iný e-mail', () => {
    const { report } = run({ aliases: new Map([['makler.a@priklad.invalid', 'iny@priklad.invalid']]) });
    expect(report.by_broker).toEqual({ 'iny@priklad.invalid': 1, 'makler.b@priklad.invalid': 2 });
  });
  it('SQL má zástupných klientov, vyhľadanie majiteľa podľa telefónu a idempotenciu', () => {
    const sql = buildOriginalMandatesSql(run().records, { batchId: '11111111-2222-3333-4444-555555555555' });
    expect(sql).toContain('is_placeholder');
    expect(sql).toContain('c.phone = v.owner_phone');
    expect(sql.match(/on conflict \(source, source_id\) do nothing/g)).toHaveLength(2);
    expect(sql).toContain("'najbyvanie-crm1'");
    expect(() => buildOriginalMandatesSql(run().records, { batchId: 'zle' })).toThrow();
  });
  it('opakovaný beh dopĺňa len archiváciu predaných a zástupných majiteľov, nič iné neprepisuje', () => {
    const sql = buildOriginalMandatesSql(run().records, { batchId: '11111111-2222-3333-4444-555555555555' });
    expect(sql).toContain("m.status = 'aktivny'");
    expect(sql).toContain('m.client_id = ph.id');
    expect(sql.match(/update mandates m set/g)).toHaveLength(2);
    expect(sql).not.toMatch(/set (title|asking_price|address|broker_id)/);
  });
});
