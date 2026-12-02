#!/usr/bin/env node
// Import klientov z crm2 (kópia CRM NajBývania) do CRM rozia. PREDVOLENE LEN DRY-RUN: nič nezapíše, nepripája sa k žiadnej databáze,
// vypíše len počty (nikdy mená, telefóny, e-maily ani adresy). SQL na vloženie sa vygeneruje len s --sql a spúšťa ho človek na STAGINGU.
//
// Vstup (CSV exportované Jankom z phpMyAdminu, pozri docs/crm2-import.md):
//   --clients <clients.csv>   stĺpce: id, agent_id, state_id, name, surname, street, city, zip, phone, email, date_of_birth, canceled, deleted
//                             (voliteľne is_company, company, ico, dic, ic_dph). Citlivé stĺpce (číslo dokladu, poznámka, súhlasy...) sa ignorujú.
//   --users <users.csv>       stĺpce: id, email, deleted (makléri v crm2; na párovanie s účtami rozia podľa e-mailu)
//   --staff <staff.txt>       voliteľné: e-maily zamestnancov rozia (jeden na riadok) na kontrolu párovania v dry-run
// Voľby:
//   --with-company            prevezme aj firemné údaje (is_company, company, ico, dic, ic_dph). PREDVOLENE VYPNUTÉ (čaká na rozhodnutie majiteľa).
//   --sql <súbor>             zapíše import ako SQL. Súbor musí byť MIMO repa alebo v priečinku import-data/ (je v .gitignore).
//   --batch <uuid>            id dávky (predvolene náhodné); podľa neho sa dá import vrátiť.
//   --force                   prepíše existujúci výstupný súbor.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname, resolve, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeClients, buildSql, parseCsv } from './lib/najbyvanie-clients.mjs';

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const fail = (msg) => { console.error(msg); process.exit(2); };

const clientsPath = value('--clients');
if (!clientsPath) fail('Použitie: node scripts/import-najbyvanie.mjs --clients clients.csv [--users users.csv] [--staff staff.txt] [--with-company] [--sql import-data/klienti.najbyvanie.sql]');
const read = (p, what) => {
  if (!existsSync(p)) fail(`Súbor ${what} neexistuje: ${p}`);
  return readFileSync(p, 'utf8');
};

const clients = parseCsv(read(clientsPath, 'clients'));
const usersPath = value('--users');
const users = usersPath ? parseCsv(read(usersPath, 'users')) : undefined;
const staffPath = value('--staff');
const staffEmails = staffPath ? read(staffPath, 'staff').split(/\r?\n/).map((l) => l.trim().toLowerCase()).filter(Boolean) : null;
const withCompany = flag('--with-company');

const { records, report } = analyzeClients({ clients, users, staffEmails, withCompany });
if (report.missing_columns.length > 0) fail(`V clients.csv chýbajú stĺpce: ${report.missing_columns.join(', ')}`);

console.log('DRY-RUN (nič sa nezapísalo, výstup obsahuje len počty)');
console.log(JSON.stringify(report, null, 2));
if (!users) console.log('Upozornenie: bez --users sa vlastníci (makléri) nepárujú, všetci klienti pôjdu na pridelenie.');
if (!withCompany) console.log('Firemné údaje (IČO, DIČ, IČ DPH) sa NEPREBERAJÚ (zapnúť prepínačom --with-company po rozhodnutí majiteľa).');

const sqlPath = value('--sql');
if (sqlPath) {
  const out = resolve(sqlPath);
  const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const rel = relative(repo, out);
  const insideRepo = rel !== '' && !rel.startsWith('..') && !rel.startsWith(`..${sep}`);
  if (insideRepo && !rel.startsWith(`import-data${sep}`)) fail('Výstupný súbor obsahuje osobné údaje a nesmie byť v repe. Použite priečinok import-data/ alebo cestu mimo repa.');
  if (existsSync(out) && !flag('--force')) fail(`Súbor už existuje: ${out} (použite --force na prepísanie)`);
  const batchId = value('--batch') ?? randomUUID();
  const sql = buildSql(records, { batchId, withCompany });
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, sql, { mode: 0o600 });
  console.log(`SQL zapísané do ${out} (dávka ${batchId}). Obsahuje osobné údaje: spusti najprv na stagingu a potom súbor zmaž.`);
} else {
  console.log('SQL sa negenerovalo (pridajte --sql na zápis súboru).');
}
