#!/usr/bin/env node
// Zlúči migrácie supabase/migrations/NNNN_*.sql do jedného SQL súboru na spustenie v Supabase SQL Editore (ostrý projekt).
// Nič sa nepripája k databáze, len číta súbory v repe a zapíše výsledok (súbor neobsahuje žiadne tajomstvá).
//
// Použitie:
//   node scripts/bundle-migrations.mjs [--od 0001] [--do 0023] [--seed] [--bucket] [--out súbor.sql] [--force]
//     --od, --do  rozsah migrácií (predvolene všetky). Pri --od 0001 sa pridá poistka: skript sa zastaví, ak databáza nie je prázdna.
//     --seed      na koniec pridá supabase/seed/branches.sql (pobočky a okresy, idempotentné, bezpečné na produkcii).
//     --bucket    na koniec pridá privátny bucket crm-templates (len Supabase, na obyčajnom Postgrese schéma storage nie je).
//     --out       cieľový súbor (mimo repa alebo v import-data/); bez --out ide výstup na štandardný výstup.
// Celý výsledok beží v jednej transakcii (begin … commit): pri akejkoľvek chybe sa nezapíše nič.
// Na konci vypíše riadok „MIGRÁCIE … OK“. SHA-256 výsledku sa vypíše na stderr (na porovnanie s tým, čo sa vložilo do editora).
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const value = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const fail = (m) => { console.error(m); process.exit(2); };

const known = new Set(['--od', '--do', '--out', '--seed', '--bucket', '--force']);
for (let i = 0; i < args.length; i += 1) {
  if (!known.has(args[i])) fail(`Neznámy parameter: ${args[i]}`);
  if (['--od', '--do', '--out'].includes(args[i])) i += 1;
}

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const migDir = join(repo, 'supabase', 'migrations');
const sha = (s) => createHash('sha256').update(s).digest('hex');

const all = readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort();
const bad = all.filter((f) => !/^\d{4}_[a-z0-9_]+\.sql$/.test(f));
if (bad.length) fail(`Neočakávaný názov migrácie: ${bad.join(', ')}`);
const nums = all.map((f) => Number(f.slice(0, 4)));
nums.forEach((n, i) => { if (n !== i + 1) fail(`Migrácie nie sú súvislé od 0001 (chýba alebo sa opakuje ${String(i + 1).padStart(4, '0')}).`); });

const parse = (n, def) => {
  const v = value(n);
  if (v === undefined) return def;
  if (!/^\d{1,4}$/.test(v)) fail(`${n} čaká číslo migrácie, napr. 0005.`);
  return Number(v);
};
const from = parse('--od', 1);
const to = parse('--do', nums.length);
if (from < 1 || to > nums.length || from > to) fail(`Rozsah ${from}–${to} je mimo 1–${nums.length}.`);
const pad = (n) => String(n).padStart(4, '0');
const files = all.slice(from - 1, to);

const parts = [];
const list = [];
for (const f of files) {
  const body = readFileSync(join(migDir, f), 'utf8').replace(/^﻿/, '');
  // Vlastné begin/commit v migrácii by predčasne ukončili spoločnú transakciu.
  if (/^\s*(begin|commit|rollback|start\s+transaction)\s*;/im.test(body)) fail(`${f} obsahuje vlastné begin/commit, zlúčenie by nebolo v jednej transakcii.`);
  list.push(`--   ${f}  sha256 ${sha(body).slice(0, 16)}`);
  parts.push(`-- ═════ ${f} ═════\n${body.trimEnd()}\n`);
}
const extras = [];
if (flag('--seed')) {
  const f = 'supabase/seed/branches.sql';
  const body = readFileSync(join(repo, f), 'utf8').replace(/^﻿/, '');
  list.push(`--   ${f}  sha256 ${sha(body).slice(0, 16)}`);
  extras.push(`-- ═════ ${f} ═════\n${body.trimEnd()}\n`);
}
if (flag('--bucket')) {
  list.push('--   buckety crm-templates, crm-broker-invoices, crm-mandate-files a crm-listing-photos (privátne, bez politík)');
  extras.push("-- ═════ Storage: privátne buckety (šablóny, faktúry makléra, súbory náborov) ═════\ninsert into storage.buckets (id, name, public) values ('crm-templates', 'crm-templates', false), ('crm-broker-invoices', 'crm-broker-invoices', false) on conflict (id) do nothing;\ninsert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('crm-mandate-files', 'crm-mandate-files', false, 20971520, array['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'image/jpeg', 'image/png', 'application/octet-stream']) on conflict (id) do nothing;\ninsert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('crm-listing-photos', 'crm-listing-photos', false, 4194304, array['image/jpeg']) on conflict (id) do nothing;\ninsert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('crm-staff-photos', 'crm-staff-photos', false, 2097152, array['image/jpeg']) on conflict (id) do nothing;\n");
}

const label = `${pad(from)}–${pad(to)}`;
const guard = from === 1 ? `-- Poistka: zlúčený súbor od 0001 patrí len do prázdnej databázy (0001 a 0002 sa nedajú spustiť druhýkrát).
do $$ begin
  if to_regclass('public.agents') is not null or to_regclass('public.staff') is not null then
    raise exception 'Databáza už obsahuje tabuľky Rozie. Zlúčený súbor od 0001 je len pre nový prázdny projekt. Nič sa nezmenilo.';
  end if;
end $$;
` : '';

const out = `-- Rozia: zlúčené migrácie ${label} (vygenerované scripts/bundle-migrations.mjs, neupravovať ručne).
-- Spustenie: Supabase → SQL Editor → New query → vložiť CELÝ obsah → Run. Ak editor upozorní na „destructive operations“, potvrď Run query.
-- Všetko beží v jednej transakcii: pri chybe sa nezapíše nič, opravíš príčinu a spustíš celé znova.
-- Úspech = posledný výsledok „MIGRÁCIE ${label} OK“.
-- Obsah:
${list.join('\n')}

begin;

${guard}
${parts.join('\n')}
${extras.join('\n')}
select 'MIGRÁCIE ${label} OK' as vysledok;

commit;
`;

const outPath = value('--out');
if (outPath) {
  const p = resolve(outPath);
  const rel = relative(repo, p);
  if (rel !== '' && !rel.startsWith('..') && !rel.startsWith(`import-data${sep}`)) fail('Výstup patrí mimo repa alebo do priečinka import-data/ (necommituje sa).');
  if (existsSync(p) && !flag('--force')) fail(`Súbor už existuje: ${p} (použite --force)`);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, out);
  console.error(`Zapísané: ${p}`);
} else {
  process.stdout.write(out);
}
console.error(`Migrácie ${label} (počet súborov ${files.length}${flag('--seed') ? ' + pobočky' : ''}${flag('--bucket') ? ' + bucket' : ''}), ${Buffer.byteLength(out)} B, sha256 ${sha(out)}`);
