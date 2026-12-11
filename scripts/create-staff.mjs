#!/usr/bin/env node
// Hromadné vytvorenie účtov tímu v CRM rozia zo zoznamu CSV (meno, email, pobocka, rola).
// PREDVOLENE LEN DRY-RUN: nič nezapíše. Ak sú v prostredí NEXT_PUBLIC_SUPABASE_URL a SUPABASE_SERVICE_ROLE_KEY, len ČÍTA,
// čo už existuje, a vypíše plán. Bez nich skontroluje iba súbor.
//
// Použitie:
//   node scripts/create-staff.mjs <zoznam.csv>                                   dry-run
//   node scripts/create-staff.mjs <zoznam.csv> --apply --yes-staging [--links-out <súbor>]
//   node scripts/create-staff.mjs <zoznam.csv> --apply --yes-production <ref> [--links-out <súbor>]
//   ... --relink                                                                  nový odkaz aj pre existujúce účty bez prihlásenia
//
// Rola v CSV: maklér | admin | financie | právnik (právnik nemá pobočku a vidí len žiadosti o zmluvy, ktoré mu maklér odoslal). Riadok bez e-mailu sa preskočí (doplní sa neskôr a skript sa spustí znova).
// Idempotentné: existujúci účet ani zamestnanca nemení, len nahlási rozdiel (rolu a pobočku mení admin v CRM → Tím).
// E-maily sa NEPOSIELAJÚ (staging nemá SMTP). Pre nové účty sa vygeneruje jednorazový odkaz na nastavenie hesla
// a zapíše sa len do súboru --links-out (práva 600, mimo repa). Do konzoly ani logov sa odkazy ani heslá nikdy nedostanú.
// Odkaz platí podľa nastavenia Auth → Email OTP Expiration (predvolene 1 hodina); neskôr ho dá --relink znova.
// Zápis do staff ide servisným kľúčom a každý pridaný zamestnanec má záznam v audit_log (staff.add, zdroj script).
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROLE_SK, normalizeEmail, parseStaffCsv, planStaff, setPasswordLink } from './lib/staff-accounts.mjs';

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const value = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const fail = (m) => { console.error(m); process.exit(2); };

const file = args.find((a) => !a.startsWith('--') && a !== value('--links-out') && a !== value('--yes-production'));
if (!file) fail('Použitie: node scripts/create-staff.mjs <zoznam.csv> [--apply --yes-staging | --apply --yes-production <ref>] [--links-out súbor] [--relink]');
if (!existsSync(file)) fail(`Súbor neexistuje: ${file}`);

const { rows, errors, skipped } = parseStaffCsv(readFileSync(file, 'utf8'));
if (errors.length > 0) { errors.forEach((e) => console.error(`CHYBA ${e}`)); fail('Opravte zoznam, nič sa nezapísalo.'); }
skipped.forEach((s) => console.log(`preskočené  riadok ${s.line} ${s.name}: ${s.reason}`));

const apply = flag('--apply');
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const site = process.env.NEXT_PUBLIC_SITE_URL || 'https://rozia-sk.vercel.app';
const linksOut = value('--links-out');

if (!url || !key) {
  if (apply) fail('Chýba NEXT_PUBLIC_SUPABASE_URL alebo SUPABASE_SERVICE_ROLE_KEY v prostredí.');
  console.log('DRY-RUN bez databázy (súbor je v poriadku):');
  rows.forEach((r) => console.log(`  ${r.email}  ${ROLE_SK[r.role]}  ${r.branch || '–'}  ${r.name}`));
  process.exit(0);
}

if (apply) {
  const prodRef = value('--yes-production');
  if (!flag('--yes-staging') && !prodRef) fail('--apply vyžaduje --yes-staging alebo --yes-production <ref projektu>.');
  if (flag('--yes-staging') && flag('--yes-production')) fail('Zvoľte len jedno: --yes-staging alebo --yes-production.');
  if (flag('--yes-production')) {
    const host = new URL(url).host;
    if (!prodRef || prodRef.startsWith('--') || host !== `${prodRef}.supabase.co`) fail(`--yes-production ${prodRef ?? ''} nesedí s ${host}. Nič sa nezapísalo.`);
  }
  if (linksOut) {
    const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
    const rel = relative(repo, resolve(linksOut));
    if (rel === '' || (!rel.startsWith('..') && !rel.startsWith(`import-data${sep}`))) fail('Súbor s odkazmi patrí mimo repa (alebo do import-data/, ktoré je v .gitignore).');
    if (existsSync(linksOut) && !flag('--force')) fail(`Súbor už existuje: ${linksOut} (použite --force)`);
  }
}

const { createClient } = await import('@supabase/supabase-js');
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

// Čítanie stavu: účty (po stránkach), zamestnanci, pobočky.
const users = new Map();
for (let page = 1; ; page += 1) {
  const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
  if (error) fail(`Účty sa nepodarilo načítať: ${error.message}`);
  data.users.forEach((u) => { if (u.email) users.set(normalizeEmail(u.email), u.id); });
  if (data.users.length < 1000) break;
}
const { data: staffRows, error: staffError } = await db.from('staff').select('id, role, branch_id, full_name, active');
if (staffError) fail(`Tím sa nepodarilo načítať: ${staffError.message}`);
const { data: branchRows, error: branchError } = await db.from('branches').select('id, name').eq('active', true);
if (branchError) fail(`Pobočky sa nepodarilo načítať: ${branchError.message}`);
const fold = (v) => String(v).normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
const plan = planStaff(rows, {
  users,
  staff: new Map(staffRows.map((s) => [s.id, s])),
  branches: new Map(branchRows.map((b) => [fold(b.name), b.id])),
});

console.log(`${apply ? 'ZÁPIS' : 'DRY-RUN (nič sa nezapísalo)'} – ${new URL(url).host}`);
plan.forEach((p) => console.log(`  ${p.action.padEnd(9)} ${p.email}  ${ROLE_SK[p.role]}  ${p.branch || '–'}  (${p.reason})`));
const count = (a) => plan.filter((p) => p.action === a).length;
console.log(`Spolu: vytvoriť ${count('create')}, doplniť do tímu ${count('add-staff')}, už existuje ${count('ok')}, líši sa ${count('differs')}, chyba ${count('error')}, preskočené ${skipped.length}`);
if (!apply) process.exit(count('error') > 0 ? 1 : 0);
if (count('error') > 0) fail('V pláne sú chyby, nič sa nezapísalo.');

const links = [];
let done = 0;
let failed = 0;
for (const p of plan) {
  let userId = p.userId;
  let linkType = null;
  let tokenHash = null;
  if (p.action === 'create') {
    // generateLink typu invite vytvorí účet bez hesla a vráti jednorazový kód; e-mail sa neposiela.
    const { data, error } = await db.auth.admin.generateLink({ type: 'invite', email: p.email, options: { data: { full_name: p.name } } });
    if (error || !data?.user) { console.error(`  CHYBA ${p.email}: účet sa nepodarilo vytvoriť`); failed += 1; continue; }
    userId = data.user.id;
    tokenHash = data.properties?.hashed_token ?? null;
    linkType = 'invite';
  } else if (flag('--relink') && (p.action === 'add-staff' || p.action === 'ok')) {
    const { data, error } = await db.auth.admin.generateLink({ type: 'recovery', email: p.email });
    if (!error) { tokenHash = data.properties?.hashed_token ?? null; linkType = 'recovery'; }
  }
  if (p.action === 'create' || p.action === 'add-staff') {
    const { error } = await db.from('staff').insert({ id: userId, branch_id: p.branchId, role: p.role, full_name: p.name, email: p.email });
    if (error) {
      console.error(`  CHYBA ${p.email}: zamestnanca sa nepodarilo zapísať`);
      if (p.action === 'create') await db.auth.admin.deleteUser(userId); // neostane účet bez roly
      failed += 1;
      continue;
    }
    await db.from('audit_log').insert({ actor: null, action: 'staff.add', entity: 'staff', entity_id: userId, detail: { role: p.role, branch: p.branchId, source: 'script:create-staff' } });
    done += 1;
    console.log(`  hotovo    ${p.email}`);
  }
  if (tokenHash && linkType) links.push({ name: p.name, email: p.email, link: setPasswordLink(site, tokenHash, linkType) });
}

if (links.length > 0) {
  if (linksOut) {
    const esc = (v) => `"${String(v).replace(/"/g, '""')}"`;
    writeFileSync(linksOut, `meno,email,odkaz_na_nastavenie_hesla\n${links.map((l) => [l.name, l.email, l.link].map(esc).join(',')).join('\n')}\n`, { mode: 0o600 });
    chmodSync(linksOut, 0o600);
    console.log(`Odkazy na nastavenie hesla (${links.length}) sú v súbore ${linksOut}. Odovzdajte ich osobne, nikam ich neposielajte hromadne.`);
  } else {
    console.log(`Vygenerovaných ${links.length} odkazov sa nezapísalo (chýba --links-out). Účty existujú; odkazy dá --relink --links-out <súbor>.`);
  }
}
console.log(`Zapísané: ${done}, chyby: ${failed}`);
process.exit(failed > 0 ? 1 : 0);
