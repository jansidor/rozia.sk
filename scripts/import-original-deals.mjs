#!/usr/bin/env node
// Ukončené obchody zo zálohy originálneho starého CRM → legacy_deals (len na zobrazenie). PREDVOLENE LEN DRY-RUN (počty, bez súm).
//   node scripts/import-original-deals.mjs --dir <csv z crm1-dump-to-csv.mjs> [--alias stary@x.sk=novy@x.sk ...] [--staff staff.txt] [--sql <súbor>] [--batch <uuid>] [--force]
// SQL obsahuje provízie makléra: súbor musí byť MIMO repa alebo v import-data/.
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv } from './lib/najbyvanie-clients.mjs';
import { analyzeLegacyDeals, buildLegacyDealsSql } from './lib/najbyvanie-legacy-deals.mjs';

const args = process.argv.slice(2);
const val = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const all = (n) => args.flatMap((a, i) => (a === n ? [args[i + 1]] : []));
const fail = (m) => { console.error(m); process.exit(2); };
const dir = val('--dir');
if (!dir) fail('Použitie: node scripts/import-original-deals.mjs --dir <csv> [--alias a=b] [--staff staff.txt] [--sql súbor] [--batch uuid] [--force]');
const load = (f) => (existsSync(join(dir, f)) ? parseCsv(readFileSync(join(dir, f), 'utf8')) : undefined);
const transactions = load('transactions.csv');
if (!transactions) fail('Chýba transactions.csv');
const aliases = new Map(all('--alias').map((x) => x.split('=').map((s) => s.trim().toLowerCase())));
const staffPath = val('--staff');
const staffEmails = staffPath ? readFileSync(staffPath, 'utf8').split(/\r?\n/).map((l) => l.trim().toLowerCase()).filter(Boolean) : null;
const { records, report } = analyzeLegacyDeals({ transactions, types: load('transactions_types.csv'), users: load('users.csv'), properties: load('n_properties.csv'), aliases, staffEmails });
if (report.missing_columns.length) fail(`V transactions.csv chýbajú stĺpce: ${report.missing_columns.join(', ')} (exportuj znova crm1-dump-to-csv.mjs).`);
console.log('DRY-RUN (nič sa nezapísalo, výstup obsahuje len počty)');
console.log(JSON.stringify(report, null, 2));
if (val('--sql')) {
  const out = resolve(val('--sql'));
  const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const rel = relative(repo, out);
  if (rel !== '' && !rel.startsWith('..') && !rel.startsWith(`import-data${sep}`)) fail('Výstupný súbor obsahuje provízie a nesmie byť v repe (len import-data/ alebo mimo repa).');
  if (existsSync(out) && !args.includes('--force')) fail(`Súbor už existuje: ${out} (použite --force)`);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, buildLegacyDealsSql(records, { batchId: val('--batch') ?? randomUUID() }), { mode: 0o600 });
  chmodSync(out, 0o600);
  console.log(`SQL zapísané do ${out}. Obsahuje provízie: spusti najprv na stagingu a potom súbor zmaž.`);
}
