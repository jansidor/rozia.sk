#!/usr/bin/env node
// Porovnanie exportu zo starého CRM (crm2) s Roziou podľa makléra: klienti, nehnuteľnosti, dopyty.
// Len číta: dva priečinky/súbory CSV, nepripája sa k žiadnej databáze. Vypíše počty (id len s --list-ids).
//   node scripts/porovnanie-crm2.mjs --dir import-data --rozia import-data/rozia-ids.csv [--staff staff.txt] [--list-ids] [--json out.json]
// rozia-ids.csv vznikne SQL zo sekcie „Porovnanie“ v docs/crm2-import.md (stĺpce: entity, source_id, broker_email).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { analyzeClients, parseCsv } from './lib/najbyvanie-clients.mjs';
import { analyzeInquiries, analyzeProperties } from './lib/najbyvanie-properties.mjs';
import { classify, clientReason, compare, formatTable, inquiryReason, isClean, propertyReason } from './lib/najbyvanie-reconcile.mjs';

const args = process.argv.slice(2);
const val = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const fail = (m) => { console.error(m); process.exit(2); };
const dir = val('--dir');
if (!dir || !val('--rozia')) fail('Použitie: node scripts/porovnanie-crm2.mjs --dir import-data --rozia import-data/rozia-ids.csv [--staff staff.txt] [--list-ids] [--json out.json]');
const load = (f) => (existsSync(join(dir, f)) ? parseCsv(readFileSync(join(dir, f), 'utf8')) : undefined);

const clients = load('clients.csv');
if (!clients) fail('Chýba clients.csv');
const users = load('users.csv');
const staffPath = val('--staff') ?? (existsSync(join(dir, 'staff.txt')) ? join(dir, 'staff.txt') : undefined);
const staffEmails = staffPath ? readFileSync(staffPath, 'utf8').split(/\r?\n/).map((l) => l.trim().toLowerCase()).filter(Boolean) : null;
const withCompany = args.includes('--with-company');

const c = analyzeClients({ clients, users, staffEmails, withCompany });
const importedClients = new Set(c.records.map((r) => r.source_id));
const expected = { clients: classify(clients.rows, importedClients, users, clientReason) };

const props = load('n_properties.csv');
if (props) {
  const pc = load('property_clients.csv');
  const linkOf = new Map();
  for (const r of pc?.rows ?? []) {
    const p = String(r.property_id ?? '').trim(); const cl = String(r.client_id ?? '').trim();
    if (p && cl) linkOf.set(p, [...(linkOf.get(p) ?? []), cl]);
  }
  const ownerOf = new Map(c.records.map((r) => [r.source_id, r.owner_email]));
  const p = analyzeProperties({
    properties: props, propertyClients: pc, users, staffEmails, importedClients: ownerOf,
    categories: load('n_categories.csv'), subcategories: load('n_subcategories.csv'), actions: load('n_actions.csv'),
    statuses: load('n_statuses.csv'), districts: load('n_districts.csv'),
  });
  const recById = new Map(p.records.map((r) => [r.source_id, r]));
  const brokerFor = (row) => { const r = recById.get(String(row.id ?? '').trim()); return r ? (r.broker_email ?? ownerOf.get(r.client_source_id) ?? null) : null; };
  expected.mandates = classify(props.rows, new Set(recById.keys()), users, propertyReason({ linkOf, importedClients }), brokerFor);
}
const inq = load('inquiries.csv');
if (inq) {
  const i = analyzeInquiries({
    inquiries: inq, users, importedClients: new Map([...importedClients].map((x) => [x, null])),
    categories: load('n_categories.csv'), inquiryCategories: load('inquiry_categories.csv'), states: load('inquiry_states.csv'),
  });
  expected.inquiries = classify(inq.rows, new Set(i.records.map((r) => r.source_id)), users, inquiryReason(importedClients));
}

const rozia = parseCsv(readFileSync(val('--rozia'), 'utf8')).rows;
const rows = compare(expected, rozia);
console.log(formatTable(rows, { listIds: args.includes('--list-ids') }));
const ok = isClean(rows);
console.log(ok ? '\nVÝSLEDOK: všetko, čo sa malo načítať, je v Rozii u správneho makléra.' : '\nVÝSLEDOK: ROZDIEL. Pozri stĺpce „chýba“ a „iný maklér“ (spusti import znova alebo zisti príčinu).');
if (val('--json')) writeFileSync(val('--json'), JSON.stringify(rows, (k, v) => (k.endsWith('_ids') && !args.includes('--list-ids') ? undefined : v), 2), { mode: 0o600 });
process.exit(ok ? 0 : 1);
