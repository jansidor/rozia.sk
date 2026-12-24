import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyzeClients, parseCsv } from '../scripts/lib/najbyvanie-clients.mjs';
import {
  analyzeInquiries, analyzeProperties, buildInquiriesSql, buildMandatesSql, propertyTypeFrom, statusFrom, transactionFrom,
} from '../scripts/lib/najbyvanie-properties.mjs';

// Vymyslené údaje: tests/fixtures/crm2 (žiadne skutočné osoby).
const FIX = join(import.meta.dirname, 'fixtures', 'crm2');
const load = (f) => parseCsv(readFileSync(join(FIX, f), 'utf8'));
const users = load('users.csv');
const staffEmails = readFileSync(join(FIX, 'staff.txt'), 'utf8').split(/\r?\n/).filter(Boolean);
const clients = analyzeClients({ clients: load('clients.csv'), users, staffEmails }).records;
const importedClients = new Map(clients.map((r) => [r.source_id, r.owner_email]));
const props = (over = {}) => analyzeProperties({
  properties: load('n_properties.csv'), users, staffEmails, importedClients,
  categories: load('n_categories.csv'), subcategories: load('n_subcategories.csv'), actions: load('n_actions.csv'),
  statuses: load('n_statuses.csv'), districts: load('n_districts.csv'), ...over,
});

describe('prevod číselníkov', () => {
  it('typ nehnuteľnosti', () => {
    expect(propertyTypeFrom('3-izbový byt')).toBe('byty');
    expect(propertyTypeFrom('Garsónka')).toBe('byty');
    expect(propertyTypeFrom('Nebytový priestor')).toBe('komercnepriestory');
    expect(propertyTypeFrom('Rodinný dom')).toBe('domy');
    expect(propertyTypeFrom('Chata')).toBe('domy');
    expect(propertyTypeFrom('Stavebný pozemok')).toBe('pozemky');
    expect(propertyTypeFrom('Kancelárie')).toBe('komercnepriestory');
    expect(propertyTypeFrom('Hotel, penzión')).toBe('stavby');
    expect(propertyTypeFrom('Garáž')).toBe('stavby');
    expect(propertyTypeFrom('')).toBeNull();
    expect(propertyTypeFrom('Iné')).toBeNull();
  });
  it('transakcia: kúpa sa neprenáša', () => {
    expect(transactionFrom('Predaj')).toBe('predaj');
    expect(transactionFrom('Prenájom')).toBe('prenajom');
    expect(transactionFrom('Nájom')).toBe('prenajom');
    expect(transactionFrom('Kúpa')).toBeNull();
  });
  it('stav: nepredaný nie je predaný', () => {
    expect(statusFrom('Predaná')).toBe('predany');
    expect(statusFrom('Nepredaná')).toBe('archiv');
    expect(statusFrom('Neaktívna')).toBe('archiv');
    expect(statusFrom('Stiahnutá z ponuky')).toBe('archiv');
    expect(statusFrom('Aktívna')).toBe('aktivny');
    expect(statusFrom('Rezervovaná')).toBe('aktivny');
    expect(statusFrom('Čudný')).toBeNull();
  });
});

describe('analyzeProperties', () => {
  it('preskočí zmazané, bez klienta, s nedovezeným klientom, kúpu a bez makléra', () => {
    const { report, records } = props();
    expect(report).toMatchObject({
      rows_total: 9, skipped_deleted: 1, skipped_no_client_link: 1, skipped_client_not_imported: 1,
      skipped_transaction_unknown: 1, skipped_no_broker: 1, to_import: 4, broker_fallback_client_owner: 1,
    });
    expect(records.map((r) => r.source_id)).toEqual(['201', '202', '203', '209']);
    expect(report.by_status).toEqual({ aktivny: 2, predany: 1, archiv: 1 });
    expect(report.unmapped_actions).toEqual({ Kúpa: 1 });
    expect(report.unmapped_statuses).toEqual({ 'Iný stav': 1 });
  });
  it('prevedie polia a vynechá provízie a surové dáta', () => {
    const { records, report } = props();
    expect(records[0]).toEqual({
      source_id: '201', client_source_id: '101', broker_email: 'makler.a@priklad.invalid', title: '3-izbový byt Skúšobná',
      transaction: 'predaj', property_type: 'byty', address: 'Skúšobná 1, Ružomberok', asking_price: '125000.00', status: 'aktivny',
    });
    expect(records[1].title).toBe('Dom, Testovacia 7, Martin');
    expect(records[2]).toMatchObject({ broker_email: null, asking_price: null, status: 'predany', property_type: 'pozemky' });
    expect(report.ignored_columns.sort()).toEqual(['data', 'gross_reward']);
    expect(JSON.stringify(records)).not.toContain('4321');
  });
  it('väzbu vezme aj z property_clients, keď n_properties nemá client_id', () => {
    const properties = parseCsv('id,agent_id,action,status,category_id\n1,2,Predaj,Aktívna,Byty\n2,2,Predaj,Aktívna,Byty');
    const propertyClients = parseCsv('property_id,client_id\n1,101\n1,102');
    const { report, records } = analyzeProperties({ properties, propertyClients, users, importedClients });
    expect(report.client_link_source).toBe('property_clients');
    expect(report.multiple_clients).toBe(1);
    expect(report.skipped_no_client_link).toBe(1);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ client_source_id: '101', property_type: 'byty', transaction: 'predaj' });
  });
  it('bez väzby na klienta neprejde nič (crm2 má property_clients prázdnu)', () => {
    const properties = parseCsv('id,agent_id,action\n1,2,Predaj');
    const { report } = analyzeProperties({ properties, users, importedClients });
    expect(report.client_link_source).toBe('žiadna');
    expect(report.to_import).toBe(0);
  });
  it('správa neobsahuje osobné údaje ani id riadkov', () => {
    const text = JSON.stringify(props().report);
    for (const s of ['Skúšobná', 'Testovacia', 'priklad.invalid', '125000', '"201"', '"101"']) expect(text).not.toContain(s);
  });
});

const run = () => analyzeInquiries({
  inquiries: load('inquiries.csv'), inquiryCategories: load('inquiry_categories.csv'), states: load('inquiry_states.csv'),
  categories: load('n_categories.csv'), users, importedClients,
});

describe('analyzeInquiries', () => {
  it('počty, väzby a cieľová tabuľka', () => {
    const { report } = run();
    expect(report).toMatchObject({
      rows_total: 4, skipped_deleted: 1, usable: 3, client_imported: 2, client_not_imported: 1,
      broker_ok: 2, broker_unknown: 1, with_categories: 2, categories_total: 3, to_import: 2, skipped_no_client: 1, target_table: 'buyer_inquiries',
    });
    expect(report.by_state).toEqual({ Aktívny: 2, Uzavretý: 1 });
  });
});

describe('buildInquiriesSql', () => {
  it('záznamy: kategórie na typy, stav, maklér podľa e-mailu; neimportovaný klient a zmazaný dopyt sa preskočia', () => {
    const { records } = run();
    expect(records.map((r) => r.source_id)).toEqual(['301', '302']);
    expect(records[0]).toMatchObject({ client_source_id: '101', status: 'aktivny', categories: ['byty', 'domy'] });
    expect(records[1]).toMatchObject({ status: 'uzavrety', categories: ['byty'] });
  });
  it('idempotentné SQL s vrátením dávky, bez osobných údajov', () => {
    const sql = buildInquiriesSql(run().records, { batchId: '11111111-2222-3333-4444-555555555555' });
    expect(sql).toContain('on conflict (source, source_id) do nothing');
    expect(sql).toContain("delete from buyer_inquiries where import_batch_id = '11111111-2222-3333-4444-555555555555'");
    expect(buildInquiriesSql([])).toContain('nič na vloženie');
    expect(() => buildInquiriesSql(run().records, { batchId: "x'; drop" })).toThrow();
  });
});

describe('buildMandatesSql', () => {
  it('idempotentné, klient podľa source_id, maklér podľa e-mailu alebo vlastník klienta', () => {
    const sql = buildMandatesSql(props().records, { batchId: '11111111-2222-3333-4444-555555555555' });
    expect(sql).toContain('on conflict (source, source_id) do nothing');
    expect(sql).toContain("join clients c on c.source = 'najbyvanie-import' and c.source_id = v.client_source_id");
    expect(sql).toContain('coalesce(s.id, c.owner_id)');
    expect(sql).toContain("c.import_batch_id = '11111111-2222-3333-4444-555555555555'");
  });
  it('apostrofy zdvojí', () => {
    const sql = buildMandatesSql([{ source_id: '1', client_source_id: '2', broker_email: null, title: "Byt 'A'", transaction: 'predaj', property_type: null, address: null, asking_price: null, status: 'aktivny' }]);
    expect(sql).toContain("'Byt ''A'''");
  });
  it('prázdny zoznam nič nevloží', () => {
    expect(buildMandatesSql([])).not.toContain('insert');
  });
});

describe('príkazový riadok', () => {
  const script = join(import.meta.dirname, '..', 'scripts', 'import-najbyvanie.mjs');
  it('dry-run vypíše len počty a nič nezapíše', () => {
    const out = execFileSync(process.execPath, [script, '--dir', FIX], { encoding: 'utf8' });
    expect(out).toContain('DRY-RUN');
    expect(out).toContain('SQL sa negenerovalo');
    for (const s of ['Testo', 'Prvý', 'priklad.invalid', '0900', 'Skúšobná', '1970-01-01']) expect(out).not.toContain(s);
  });
  it('odmietne zapísať SQL do repa mimo import-data/', () => {
    expect(() => execFileSync(process.execPath, [script, '--dir', FIX, '--sql', join(FIX, 'x.sql')], { stdio: 'pipe' })).toThrow();
    expect(existsSync(join(FIX, 'x.sql'))).toBe(false);
  });
  it('so --sql zapíše klientov aj nábory v jednej transakcii', () => {
    const out = join(mkdtempSync(join(tmpdir(), 'crm2-')), 'import.najbyvanie.sql');
    execFileSync(process.execPath, [script, '--dir', FIX, '--sql', out, '--batch', '11111111-2222-3333-4444-555555555555'], { stdio: 'pipe' });
    const sql = readFileSync(out, 'utf8');
    expect(sql.indexOf('insert into clients')).toBeLessThan(sql.indexOf('insert into mandates'));
    expect(sql.trim().endsWith('commit;')).toBe(true);
    expect(sql.match(/begin;/g)).toHaveLength(1);
  });
});

import { analyzeTransactions, closedState, matchListings } from '../scripts/lib/najbyvanie-properties.mjs';
import { parseCsv as parseCsv2 } from '../scripts/lib/najbyvanie-clients.mjs';

describe('obchody a spárovanie s inzerátmi', () => {
  it('closedState rozlíši príznak aj dátum', () => {
    expect(['0', '', '0000-00-00', '1', '2026-11-30 10:00:00', 'x'].map(closedState)).toEqual(['otvoreny', 'otvoreny', 'otvoreny', 'uzavrety', 'uzavrety', 'uzavrety'].map((v, i) => (i === 5 ? 'neznamy' : v)));
  });
  it('počíta uzavreté obchody a sale_count podľa makléra bez peňazí', () => {
    const t = parseCsv2('id,type_id,property_id,agent_id,commission,sale_count,closed\n1,1,5,2,999,1,1\n2,1,6,2,50,0.5,2026-11-01\n3,2,7,3,10,1,0\n4,1,8,0,10,1,1\n1,1,9,2,1,1,1');
    const u = parseCsv2('id,email,deleted\n2,a@x.invalid,0\n3,b@x.invalid,0');
    const { report, byBroker } = analyzeTransactions({ transactions: t, users: u, types: parseCsv2('id,name\n1,Predaj\n2,Prenájom') });
    expect(report.skipped_duplicate_id).toBe(1);
    expect(report.closed_total).toBe(3);
    expect(report.by_type).toEqual({ Predaj: 3, Prenájom: 1 });
    expect(byBroker.get('a@x.invalid')).toEqual({ rows: 2, closed: 2, sale_sum: 1.5 });
    expect(byBroker.get('(bez makléra)')).toEqual({ rows: 1, closed: 1, sale_sum: 1 });
    expect(report.ignored_columns).toEqual(['commission']);
  });
  it('páruje nehnuteľnosti s inzerátmi podľa object_id aj url', () => {
    const p = parseCsv2('id,object_id,url,deleted\n1,555,,0\n2,,https://www.realitynb.sk/detail/777/byt-x/,0\n3,999,,0\n4,555,,1');
    const l = parseCsv2('source_id,broker_email\n555,A@x.invalid\n777,');
    expect(matchListings({ properties: p, listings: l })).toEqual({
      properties: 3, matched_object_id: 1, matched_url: 1, unmatched: 1, matched_with_broker: 1, by_broker: { 'a@x.invalid': 1 },
    });
  });
});
