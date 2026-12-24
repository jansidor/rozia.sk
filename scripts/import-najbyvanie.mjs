#!/usr/bin/env node
// Import z crm2 (kópia CRM NajBývania) do CRM rozia: klienti, nehnuteľnosti (→ nábory) a rozbor dopytov.
// PREDVOLENE LEN DRY-RUN: nič nezapíše, nepripája sa k žiadnej databáze (ani k MySQL crm2, ani k Supabase),
// vypíše len počty (nikdy mená, telefóny, e-maily, adresy ani id riadkov). SQL sa vygeneruje len s --sql a spúšťa ho človek na STAGINGU.
//
// Vstup: CSV exportované Jankom z phpMyAdminu (len SELECT, návod crm2/NAVOD-JANKO-EXPORT-CSV.md, technicky docs/crm2-import.md).
//   --dir <priečinok>         načíta súbory so štandardnými názvami (ktorýkoľvek môže chýbať, okrem clients.csv):
//                             clients.csv, users.csv, staff.txt, n_properties.csv, property_clients.csv, n_categories.csv,
//                             n_subcategories.csv, n_actions.csv, n_statuses.csv, n_districts.csv, inquiries.csv,
//                             inquiry_categories.csv, inquiry_states.csv
//   Jednotlivé súbory sa dajú zadať aj priamo (prepíšu --dir):
//   --clients <csv>  --users <csv>  --staff <txt>  --properties <csv>  --property-clients <csv>  --inquiries <csv>
//   --transactions <csv>  --transaction-types <csv>   obchody (len počty podľa makléra na kontrolu past_closed_cases, nič sa nevkladá)
//   --listings <csv>          Inzeráty z Rozie (source_id, broker_email, SQL v docs/crm2-import.md) na spárovanie s nehnuteľnosťami
//   --staff <staff.txt>       e-maily zamestnancov rozia (jeden na riadok) na kontrolu párovania maklérov
// Voľby:
//   --with-company            prevezme aj firemné údaje klienta (IČO, DIČ, IČ DPH). PREDVOLENE VYPNUTÉ (čaká na rozhodnutie majiteľa).
//   --inquiries-only          SQL len s dopytmi (buyer_inquiries), bez klientov a náborov; klienti už musia byť v databáze.
//   --no-properties           nehnuteľnosti ani pri prítomnom n_properties.csv nezahrnie do SQL (len rozbor).
//   --sql <súbor>             zapíše import ako SQL. Súbor musí byť MIMO repa alebo v priečinku import-data/ (je v .gitignore).
//   --batch <uuid>            id dávky (predvolene náhodné); podľa neho sa dá import vrátiť.
//   --force                   prepíše existujúci výstupný súbor.
import { chmodSync, readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname, join, resolve, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeClients, buildSql, parseCsv } from './lib/najbyvanie-clients.mjs';
import { analyzeInquiries, analyzeProperties, analyzeTransactions, matchListings, buildInquiriesSql, buildMandatesSql } from './lib/najbyvanie-properties.mjs';

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const fail = (msg) => { console.error(msg); process.exit(2); };

const dir = value('--dir');
/** Cesta zo zadaného prepínača, inak štandardný súbor v --dir (ak existuje). */
const pathOf = (opt, file) => value(opt) ?? (dir && existsSync(join(dir, file)) ? join(dir, file) : undefined);
const read = (p, what) => {
  if (!existsSync(p)) fail(`Súbor ${what} neexistuje: ${p}`);
  return readFileSync(p, 'utf8');
};
const csv = (opt, file) => {
  const p = pathOf(opt, file);
  return p ? parseCsv(read(p, file)) : undefined;
};

const clientsPath = pathOf('--clients', 'clients.csv');
if (!clientsPath) fail('Použitie: node scripts/import-najbyvanie.mjs --dir import-data [--with-company] [--sql import-data/import.najbyvanie.sql]\n'
  + '   alebo: --clients clients.csv [--users users.csv] [--staff staff.txt] [--properties n_properties.csv] [--inquiries inquiries.csv]');

const clients = parseCsv(read(clientsPath, 'clients.csv'));
const users = csv('--users', 'users.csv');
const staffPath = pathOf('--staff', 'staff.txt');
const staffEmails = staffPath ? read(staffPath, 'staff.txt').split(/\r?\n/).map((l) => l.trim().toLowerCase()).filter(Boolean) : null;
const withCompany = flag('--with-company');

const { records, report } = analyzeClients({ clients, users, staffEmails, withCompany });
if (report.missing_columns.length > 0) fail(`V clients.csv chýbajú stĺpce: ${report.missing_columns.join(', ')}`);
const importedClients = new Map(records.map((r) => [r.source_id, r.owner_email]));

const properties = csv('--properties', 'n_properties.csv');
let propertyResult = null;
if (properties) {
  propertyResult = analyzeProperties({
    properties,
    propertyClients: csv('--property-clients', 'property_clients.csv'),
    users, staffEmails, importedClients,
    categories: csv('--categories', 'n_categories.csv'),
    subcategories: csv('--subcategories', 'n_subcategories.csv'),
    actions: csv('--actions', 'n_actions.csv'),
    statuses: csv('--statuses', 'n_statuses.csv'),
    districts: csv('--districts', 'n_districts.csv'),
  });
  if (propertyResult.report.missing_columns.length > 0) fail(`V n_properties.csv chýbajú stĺpce: ${propertyResult.report.missing_columns.join(', ')}`);
}

const inquiries = csv('--inquiries', 'inquiries.csv');
let inquiryReport = null;
let inquiryRecords = [];
if (inquiries) {
  const inq = analyzeInquiries({
    inquiries, users, importedClients, categories: csv('--categories', 'n_categories.csv'),
    inquiryCategories: csv('--inquiry-categories', 'inquiry_categories.csv'),
    states: csv('--inquiry-states', 'inquiry_states.csv'),
  });
  inquiryReport = inq.report;
  inquiryRecords = inq.records;
  if (inquiryReport.missing_columns.length > 0) fail(`V inquiries.csv chýbajú stĺpce: ${inquiryReport.missing_columns.join(', ')}`);
}

const transactions = csv('--transactions', 'transactions.csv');
let transactionReport = null;
if (transactions) {
  const t = analyzeTransactions({ transactions, users, types: csv('--transaction-types', 'transactions_types.csv') });
  if (t.report.missing_columns.length > 0) fail(`V transactions.csv chýbajú stĺpce: ${t.report.missing_columns.join(', ')}`);
  transactionReport = { ...t.report, by_broker: Object.fromEntries(t.byBroker) };
}
const listingsCsv = csv('--listings', 'rozia-listings.csv');
const listingMatch = listingsCsv && properties ? matchListings({ properties, listings: listingsCsv }) : null;

console.log('DRY-RUN (nič sa nezapísalo, výstup obsahuje len počty)');
console.log(JSON.stringify({
  klienti: report, nehnutelnosti: propertyResult?.report ?? 'nezadané', dopyty: inquiryReport ?? 'nezadané',
  obchody: transactionReport ?? 'nezadané', inzeraty_v_rozii: listingMatch ?? 'nezadané',
}, null, 2));
if (transactionReport) console.log('Obchody sa do Rozie NEPREBERAJÚ ako záznamy: počty podľa makléra slúžia na kontrolu ručne nahraných minulých predajov (past_closed_cases, 0069).');
if (!users) console.log('Upozornenie: bez users.csv sa makléri nepárujú, všetci klienti pôjdu na pridelenie.');
if (!withCompany) console.log('Firemné údaje (IČO, DIČ, IČ DPH) sa NEPREBERAJÚ (zapnúť prepínačom --with-company po rozhodnutí majiteľa).');
if (propertyResult && propertyResult.report.client_link_source === 'žiadna') {
  console.log('Upozornenie: nehnuteľnosti nemajú väzbu na klienta (ani client_id, ani property_clients.csv), do rozia nepôjde žiadna.');
}
if (inquiryReport) console.log('Dopyty idú do buyer_inquiries (migrácia 0037). --inquiries-only vygeneruje SQL len s dopytmi (klienti už musia byť v databáze).');

const sqlPath = value('--sql');
if (sqlPath) {
  const out = resolve(sqlPath);
  const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const rel = relative(repo, out);
  const insideRepo = rel !== '' && !rel.startsWith('..') && !rel.startsWith(`..${sep}`);
  if (insideRepo && !rel.startsWith(`import-data${sep}`)) fail('Výstupný súbor obsahuje osobné údaje a nesmie byť v repe. Použite priečinok import-data/ alebo cestu mimo repa.');
  if (existsSync(out) && !flag('--force')) fail(`Súbor už existuje: ${out} (použite --force na prepísanie)`);
  const batchId = value('--batch') ?? randomUUID();
  let sql = flag('--inquiries-only')
    ? `-- Dopyty z crm2. OBSAHUJE väzby na klientov: nepatrí do repa ani do chatu, po použití zmazať.\nbegin;\n${buildInquiriesSql(inquiryRecords, { batchId })}commit;\n`
    : buildSql(records, { batchId, withCompany });
  if (!flag('--inquiries-only') && inquiryRecords.length > 0) {
    sql = sql.replace(/commit;\n$/, `${buildInquiriesSql(inquiryRecords, { batchId })}commit;\n`);
  }
  if (!flag('--inquiries-only') && propertyResult && !flag('--no-properties')) {
    sql = sql.replace(/commit;\n$/, `${buildMandatesSql(propertyResult.records, { batchId })}commit;\n`);
  }
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, sql, { mode: 0o600 });
  chmodSync(out, 0o600); // mode platí len pre nový súbor; pri --force by ostali staré (napr. čitateľné pre všetkých) práva
  console.log(`SQL zapísané do ${out} (dávka ${batchId}). Obsahuje osobné údaje: spusti najprv na stagingu a potom súbor zmaž.`);
} else {
  console.log('SQL sa negenerovalo (pridajte --sql na zápis súboru).');
}
