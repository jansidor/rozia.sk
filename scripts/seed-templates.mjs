#!/usr/bin/env node
// Naplnenie knižnice šablón (document_templates) z priečinka so súbormi z knižnice NajBývania (84 súborov v 17 kategóriách).
// PREDVOLENE LEN DRY-RUN: nič nezapíše ani nenahrá, nepripája sa k databáze. Vypíše súhrn a zoznam toho, čo sa nezaradilo podľa pravidla.
//
// Použitie:
//   node scripts/seed-templates.mjs <priečinok-so-sablonami> [--manifest import-data/sablony.csv] [--sql import-data/sablony.najbyvanie.sql] [--upload --yes-staging | --upload --yes-production <ref>]
// Priečinok: prvý podpriečinok = kategória (napr. "Rezervácia nehnuteľnosti/Trojdohoda byt v2.5.docx"). Súbory mimo podpriečinka sú kategória "Ostatné".
// Preskočí sa: obrázky a logá, xlsx, dohody s obchodnými zástupcami (Manažérstvo), duplikáty (rovnaký kontrolný súčet).
// Starý .doc sa nezaradí, kým ho niekto nepreoperuje na .docx (napr. `soffice --headless --convert-to docx --outdir <cieľ> *.doc`) a nespustí sa to znova.
//
// --upload nahrá súbory do PRIVÁTNEHO bucketu Supabase Storage (predvolene `crm-templates`, premenná CRM_TEMPLATES_BUCKET) servisným kľúčom
// (NEXT_PUBLIC_SUPABASE_URL a SUPABASE_SERVICE_ROLE_KEY z prostredia). Vyžaduje --yes-staging (vedome na stagingu) alebo
// --yes-production <ref projektu> (ostrý projekt; ref musí sedieť s adresou v NEXT_PUBLIC_SUPABASE_URL). Nič neprepíše (upsert vypnutý).
// Bucket vytvor ručne ako Private a nepridávaj mu žiadne politiky pre anon ani authenticated.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTemplatesSql, planLibrary, storagePath } from './lib/templates.mjs';

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const value = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const fail = (m) => { console.error(m); process.exit(2); };

const dir = args.find((a) => !a.startsWith('--') && a !== value('--manifest') && a !== value('--sql') && a !== value('--yes-production'));
if (!dir) fail('Použitie: node scripts/seed-templates.mjs <priečinok-so-sablonami> [--manifest súbor.csv] [--sql súbor.sql] [--upload --yes-staging]');
const root = resolve(dir);
if (!existsSync(root) || !statSync(root).isDirectory()) fail(`Priečinok neexistuje: ${root}`);

const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
const files = walk(root).filter((p) => !/(^|[\\/])(\.|~\$)/.test(relative(root, p)))
  .map((p) => ({ path: relative(root, p).split(sep).join('/'), full: p, content: readFileSync(p) }));
if (files.length === 0) fail('V priečinku nie sú žiadne súbory.');

const { items, summary } = planLibrary(files);
console.log('DRY-RUN (nič sa nezapísalo ani nenahralo)');
console.log(JSON.stringify(summary, null, 2));
const show = (title, list, fmt) => { if (list.length > 0) { console.log(`\n${title} (${list.length}):`); list.forEach((i) => console.log(`  - ${fmt(i)}`)); } };
show('Nezaradené podľa pravidla (kód z názvu, skontrolujte)', items.filter((i) => i.action === 'import' && !i.rule), (i) => `${i.path} -> ${i.code}`);
show('Treba previesť .doc na .docx', items.filter((i) => i.action === 'convert'), (i) => i.path);
show('Kolízie kódov (pridaná prípona podľa súčtu)', items.filter((i) => i.collision), (i) => `${i.path} -> ${i.code}`);
show('Preskočené', items.filter((i) => i.action === 'skip'), (i) => `${i.path}: ${i.reason}`);

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const guardOut = (p) => {
  const out = resolve(p);
  const rel = relative(repo, out);
  if (rel !== '' && !rel.startsWith('..') && !rel.startsWith(`import-data${sep}`)) fail('Výstup patrí mimo repa alebo do priečinka import-data/.');
  if (existsSync(out) && !flag('--force')) fail(`Súbor už existuje: ${out} (použite --force)`);
  mkdirSync(dirname(out), { recursive: true });
  return out;
};

const manifest = value('--manifest');
if (manifest) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = ['code,family,variant,category,action,reason,rule,sha256_8,path'].concat(
    items.map((i) => [i.code, i.family, i.variant_label, i.category, i.action, i.reason, i.rule, i.sha256.slice(0, 8), i.path].map(esc).join(',')));
  writeFileSync(guardOut(manifest), `${lines.join('\n')}\n`);
  console.log(`\nZoznam zapísaný: ${manifest}`);
}
const sqlPath = value('--sql');
if (sqlPath) {
  writeFileSync(guardOut(sqlPath), buildTemplatesSql(items));
  console.log(`SQL zapísané: ${sqlPath}`);
}

if (flag('--upload')) {
  const prodRef = value('--yes-production');
  if (!flag('--yes-staging') && !prodRef) fail('--upload vyžaduje --yes-staging alebo --yes-production <ref projektu>.');
  if (flag('--yes-staging') && flag('--yes-production')) fail('Zvoľte len jedno: --yes-staging alebo --yes-production.');
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) fail('Chýba NEXT_PUBLIC_SUPABASE_URL alebo SUPABASE_SERVICE_ROLE_KEY v prostredí.');
  if (flag('--yes-production')) {
    const host = new URL(url).host;
    if (!prodRef || prodRef.startsWith('--') || host !== `${prodRef}.supabase.co`) fail(`--yes-production ${prodRef ?? ''} nesedí s ${host}. Nič sa nenahralo.`);
  }
  const bucket = process.env.CRM_TEMPLATES_BUCKET || 'crm-templates';
  const { createClient } = await import('@supabase/supabase-js');
  const supa = createClient(url, key, { auth: { persistSession: false } });
  console.log(`\nNahrávam do ${new URL(url).host}, bucket ${bucket} (upsert vypnutý)`);
  const byPath = new Map(files.map((f) => [f.path, f]));
  let ok = 0; let exists = 0; let bad = 0;
  for (const i of items.filter((x) => x.action === 'import')) {
    const f = byPath.get(i.path);
    const type = i.ext === '.pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    const { error } = await supa.storage.from(bucket).upload(storagePath(i), f.content, { contentType: type, upsert: false });
    if (!error) ok += 1; else if (/exist|duplicate/i.test(error.message)) exists += 1; else { bad += 1; console.error(`  chyba: ${i.code}: ${error.message}`); }
  }
  console.log(`Nahrané ${ok}, už existovali ${exists}, chyby ${bad}.`);
  if (bad > 0) process.exit(1);
}
