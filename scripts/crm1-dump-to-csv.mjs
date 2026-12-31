#!/usr/bin/env node
// Prevedie mysqldump (.sql) zálohy starého CRM na CSV súbory so štandardnými názvami pre scripts/import-najbyvanie.mjs.
// Vyberá LEN povolené stĺpce (bez hesiel, provízií, poznámok, dokladov, súhlasov, stĺpca data). Nič nepripája, nič nezapisuje do databázy.
//   node scripts/crm1-dump-to-csv.mjs <dump.sql> <výstupný priečinok MIMO repa alebo import-data/>
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ALLOWED = {
  clients: ['id', 'agent_id', 'state_id', 'name', 'surname', 'street', 'city', 'zip', 'phone', 'email', 'date_of_birth', 'is_company', 'company', 'ico', 'dic', 'ic_dph', 'canceled', 'deleted', 'created_at'],
  users: ['id', 'email', 'deleted'],
  n_properties: ['id', 'object_id', 'url', 'agent_id', 'n_agent_id', 'branch_id', 'title', 'street', 'street_number', 'district_id', 'category_id', 'subcategory_id', 'action', 'status', 'price', 'deleted'],
  property_clients: ['property_id', 'client_id', 'role_id'],
  n_categories: ['id', 'name'], n_subcategories: ['id', 'name'], n_actions: ['id', 'name'], n_statuses: ['id', 'name'],
  inquiries: ['id', 'client_id', 'agent_id', 'state_id', 'created_at', 'deleted'],
  inquiry_categories: ['inquiry_id', 'category_id'], inquiry_states: ['id', 'name'],
  transactions: ['id', 'type_id', 'property_id', 'agent_id', 'collaboration', 'sale_count', 'closed', 'netto_reward', 'applied_coefficient'],
  transactions_types: ['id', 'name'],
};
const ESC = { n: '\n', r: '\r', t: '\t', 0: '\0', b: '\b', Z: '\x1a' };

/** Rozparsuje INSERT príkazy mysqldumpu na { tabuľka: [riadok-objekt] }; stĺpce berie z CREATE TABLE alebo zo zoznamu v INSERT. */
export function parseDump(sql, only = null) {
  const cols = {};
  for (const m of sql.matchAll(/CREATE TABLE `(\w+)` \(([\s\S]*?)\n\) ENGINE/g)) cols[m[1]] = [...m[2].matchAll(/^\s+`(\w+)` /gm)].map((x) => x[1]);
  const out = {};
  const re = /INSERT INTO `(\w+)` (?:\(([^)]*)\) )?VALUES\s*/g;
  let m;
  while ((m = re.exec(sql))) {
    const t = m[1];
    const names = m[2] ? m[2].split(',').map((x) => x.trim().replace(/`/g, '')) : cols[t];
    let i = re.lastIndex;
    const wanted = !only || only.has(t);
    for (;;) {
      while (sql[i] === ' ' || sql[i] === '\n' || sql[i] === ',') i += 1;
      if (sql[i] !== '(') break;
      i += 1;
      const row = [];
      for (;;) {
        if (sql[i] === "'") {
          i += 1; let s = '';
          for (;;) {
            const c = sql[i];
            if (c === '\\') { s += ESC[sql[i + 1]] ?? sql[i + 1]; i += 2; }
            else if (c === "'") { if (sql[i + 1] === "'") { s += "'"; i += 2; } else { i += 1; break; } }
            else { s += c; i += 1; }
          }
          row.push(s);
        } else {
          let j = i; while (sql[j] !== ',' && sql[j] !== ')') j += 1;
          const tok = sql.slice(i, j); i = j; row.push(tok === 'NULL' ? null : tok);
        }
        if (sql[i] === ',') { i += 1; continue; }
        i += 1; break; // ')'
      }
      if (wanted) { if (row.length !== names.length) throw new Error(`Tabuľka ${t}: ${row.length} hodnôt, ${names.length} stĺpcov`); (out[t] ??= []).push(Object.fromEntries(names.map((n, k) => [n, row[k]]))); }
    }
    re.lastIndex = i;
  }
  return out;
}

const q = (v) => { const s = v == null ? '' : String(v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

export function toCsv(rows, fields) {
  return `${fields.join(',')}\n${rows.map((r) => fields.map((f) => q(r[f])).join(',')).join('\n')}\n`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dump, dir] = process.argv.slice(2);
  if (!dump || !dir) { console.error('Použitie: node scripts/crm1-dump-to-csv.mjs <dump.sql> <výstupný priečinok>'); process.exit(2); }
  const out = resolve(dir);
  const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const rel = relative(repo, out);
  if (rel !== '' && !rel.startsWith('..') && !rel.startsWith(`import-data${sep}`) && rel !== 'import-data') { console.error('Výstup obsahuje osobné údaje a nesmie byť v repe (len import-data/ alebo mimo repa).'); process.exit(2); }
  if (!existsSync(dump)) { console.error(`Súbor neexistuje: ${dump}`); process.exit(2); }
  const data = parseDump(readFileSync(dump, 'utf8'), new Set(Object.keys(ALLOWED)));
  mkdirSync(out, { recursive: true, mode: 0o700 });
  for (const [t, fields] of Object.entries(ALLOWED)) {
    const rows = data[t] ?? [];
    writeFileSync(join(out, `${t}.csv`), toCsv(rows, fields), { mode: 0o600 });
    console.log(`${t}: ${rows.length} riadkov`);
  }
}
