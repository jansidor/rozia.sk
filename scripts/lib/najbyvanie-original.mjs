// Nehnuteľnosti zo zálohy ORIGINÁLNEHO starého CRM → nábory v Rozii (mandates). Čisté funkcie bez prístupu k databáze.
// Nehnuteľnosť bez majiteľa dostane zástupného klienta „Majiteľ neurčený (import)“ (jeden na makléra, migrácia 0082).
// Majiteľ, ak ho originál pozná (property_clients, rola Predávajúci), sa hľadá v Rozii podľa telefónu a e-mailu, nie podľa id.
import { codebook, propertyTypeFrom, transactionFrom } from './najbyvanie-properties.mjs';
import { normalizeEmail, normalizePhone } from './najbyvanie-clients.mjs';

const clean = (v) => String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
const truthy = (v) => ['1', 'true', 'yes', 'ano', 'áno'].includes(clean(v).toLowerCase());
const fold = (v) => clean(v).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const lit = (v) => (v == null ? 'null' : `'${String(v).replace(/'/g, "''")}'`);
const bump = (o, k, n = 1) => { o[k] = (o[k] ?? 0) + n; };

export const PLACEHOLDER_NAME = 'Majiteľ neurčený (import)';
export const PLACEHOLDER_SOURCE = 'najbyvanie-crm1-owner';
export const MANDATE_SOURCE = 'najbyvanie-crm1';

/** Stav náboru a dôvod archivácie zo stavu originálu. Predané, prenajaté a zrušené idú do archívu (nepočítajú sa do úrovní makléra). */
export function originalStatus(name) {
  const s = fold(name);
  if (/predan|zrealizov|prenajat/.test(s)) return { status: 'archiv', reason: 'Predané alebo prenajaté v starom CRM' };
  if (/zrusen/.test(s)) return { status: 'archiv', reason: 'Zrušené v starom CRM' };
  if (/aktiv|kontakt|rezerv|inkognit|korekc/.test(s)) return { status: 'aktivny', reason: null };
  return { status: 'archiv', reason: 'Import zo starého CRM' };
}

const price = (raw) => {
  const s = clean(raw).replace(/\s/g, '').replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return n > 0 && n < 1e10 ? n.toFixed(2) : null;
};
const TYPE_TITLE = { byty: 'Byt', domy: 'Dom', pozemky: 'Pozemok', komercnepriestory: 'Komerčný priestor', stavby: 'Stavba' };

/**
 * @param aliases Map e-mail v starom CRM → e-mail zamestnanca v Rozii (napr. jansidor@najbyvanie.sk → mastercontactsk@gmail.com)
 * @param clientsRows riadky clients.csv originálu (na zistenie telefónu a e-mailu majiteľa)
 * @param staffEmails e-maily aktívnych zamestnancov Rozie (voliteľné, len na hlásenie)
 */
export function analyzeOriginalProperties({
  properties, propertyClients, clients, users, categories, subcategories, actions, statuses, aliases = new Map(), staffEmails = null,
}) {
  const cats = codebook(categories); const subs = codebook(subcategories); const acts = codebook(actions); const stats = codebook(statuses);
  const userById = new Map((users?.rows ?? []).map((u) => [clean(u.id), u]));
  const clientById = new Map((clients?.rows ?? []).map((c) => [clean(c.id), c]));
  const staffSet = staffEmails ? new Set(staffEmails.map((e) => e.toLowerCase())) : null;
  const sellers = new Map(); // id nehnuteľnosti → id klienta (rola 2 = Predávajúci), inak prvá väzba
  for (const r of propertyClients?.rows ?? []) {
    const p = clean(r.property_id); const c = clean(r.client_id);
    if (!p || !c) continue;
    if (clean(r.role_id) === '2' || !sellers.has(p)) sellers.set(p, c);
  }
  const report = {
    rows_total: properties.rows.length, skipped_deleted: 0, skipped_no_broker: 0, skipped_transaction: 0, skipped_not_in_staff: 0, skipped_test: 0, archived_by_title: 0,
    to_import: 0, with_owner: 0, owner_placeholder: 0, by_status: {}, by_broker: {}, skipped_brokers: {}, unmapped_statuses: {},
  };
  const records = [];
  for (const row of properties.rows) {
    const id = clean(row.id);
    if (!id) continue;
    if (truthy(row.deleted)) { report.skipped_deleted += 1; continue; }
    if (/^test\b/.test(fold(row.title))) { report.skipped_test += 1; continue; }
    const u = userById.get(clean(row.agent_id));
    let email = u && !truthy(u.deleted) ? normalizeEmail(u.email ?? '') : null;
    if (email && aliases.has(email)) email = aliases.get(email);
    if (!email) { report.skipped_no_broker += 1; bump(report.skipped_brokers, '(zmazaný alebo neznámy maklér)'); continue; }
    if (staffSet && !staffSet.has(email)) { report.skipped_not_in_staff += 1; bump(report.skipped_brokers, email); continue; }
    const actionName = acts.get(clean(row.action)) ?? clean(row.action);
    const transaction = transactionFrom(actionName);
    if (!transaction) { report.skipped_transaction += 1; continue; }
    const type = propertyTypeFrom(subs.get(clean(row.subcategory_id)) ?? '') ?? propertyTypeFrom(cats.get(clean(row.category_id)) ?? '');
    const statusName = stats.get(clean(row.status)) ?? clean(row.status);
    let st = originalStatus(statusName);
    // V starom CRM sa predané často označí len v názve, stav ostane „aktívna“: takú nehnuteľnosť archivujeme.
    if (st.status === 'aktivny' && /\bpredan|\bprenajat/.test(fold(row.title))) { st = { status: 'archiv', reason: 'Predané alebo prenajaté v starom CRM' }; report.archived_by_title += 1; }
    if (st.reason === 'Import zo starého CRM') bump(report.unmapped_statuses, statusName || '(prázdne)');
    const addr = [[clean(row.street), clean(row.street_number)].filter(Boolean).join(' ')].filter(Boolean).join(', ').slice(0, 300) || null;
    const title = (clean(row.title) || [TYPE_TITLE[type] ?? 'Nehnuteľnosť', addr].filter(Boolean).join(', ')).slice(0, 200);
    const owner = clientById.get(sellers.get(id) ?? '');
    const ownerPhone = owner ? normalizePhone(owner.phone ?? '') : null;
    const ownerEmail = owner ? normalizeEmail(owner.email ?? '') : null;
    const hasOwner = Boolean(ownerPhone || ownerEmail);
    if (hasOwner) report.with_owner += 1; else report.owner_placeholder += 1;
    bump(report.by_status, st.status);
    bump(report.by_broker, email);
    records.push({
      source_id: id.slice(0, 40), broker_email: email, title, transaction, property_type: type, address: addr, asking_price: price(row.price),
      status: st.status, archive_reason: st.reason, owner_phone: ownerPhone, owner_email: ownerEmail,
    });
  }
  report.to_import = records.length;
  return { records, report };
}

/**
 * SQL: najprv zástupní klienti (jeden na makléra), potom nábory. Klienta hľadá podľa telefónu a e-mailu (nie podľa id),
 * inak zástupný. Opakovanie nič nezdvojí (unique source, source_id). Vyžaduje migráciu 0082.
 */
export function buildOriginalMandatesSql(records, { batchId }) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(batchId)) throw new Error('Neplatné id dávky');
  if (records.length === 0) return '-- Nábory z originálu: nič na vloženie.\n';
  const brokers = [...new Set(records.map((r) => r.broker_email))].sort();
  const syncRows = records.filter((r) => r.status === 'archiv' && r.archive_reason === 'Predané alebo prenajaté v starom CRM').map((r) => `(${lit(r.source_id)}, ${lit(r.archive_reason)})`);
  const rows = records.map((r) => `(${[lit(r.source_id), lit(r.broker_email), lit(r.title), lit(r.transaction), lit(r.property_type), lit(r.address), lit(r.asking_price), lit(r.status), lit(r.archive_reason), lit(r.owner_phone), lit(r.owner_email)].join(', ')})`);
  return [
    '-- Nábory z originálneho starého CRM. OBSAHUJE OSOBNÉ ÚDAJE (telefón a e-mail majiteľa): nepatrí do repa ani do chatu, po použití zmazať.',
    `-- Dávka ${batchId}: ${records.length} nehnuteľností, ${brokers.length} makléri. Vyžaduje migráciu 0082.`,
    `-- Vrátenie TOHTO behu (NIKDY nemazať podľa samotného source, zasiahlo by nábory z predošlých behov a ich úpravy): delete from mandates where source = '${MANDATE_SOURCE}' and created_at >= '${new Date().toISOString()}'; delete from clients where source = '${PLACEHOLDER_SOURCE}' and import_batch_id = '${batchId}' and not exists (select 1 from mandates m where m.client_id = clients.id);`,
    'begin;',
    'insert into clients (source, source_id, full_name, owner_id, branch_id, is_placeholder, import_batch_id)',
    `select '${PLACEHOLDER_SOURCE}', lower(s.email), ${lit(PLACEHOLDER_NAME)}, s.id, s.branch_id, true, '${batchId}'::uuid`,
    `from staff s where s.active and lower(s.email) in (${brokers.map(lit).join(', ')})`,
    'on conflict (source, source_id) do nothing;',
    'insert into mandates (source, source_id, client_id, broker_id, branch_id, title, transaction, property_type, address, asking_price, status, archived_at, archive_reason)',
    `select '${MANDATE_SOURCE}', v.source_id, coalesce(own.id, ph.id), s.id, s.branch_id, v.title, v.transaction, v.property_type, v.address, v.asking_price::numeric, v.status,`,
    "       case when v.status = 'archiv' then now() end, v.archive_reason",
    'from (values',
    rows.join(',\n'),
    ') as v (source_id, broker_email, title, transaction, property_type, address, asking_price, status, archive_reason, owner_phone, owner_email)',
    'join staff s on lower(s.email) = v.broker_email and s.active',
    `join clients ph on ph.source = '${PLACEHOLDER_SOURCE}' and ph.source_id = v.broker_email`,
    'left join lateral (select c.id from clients c where not c.is_placeholder and c.anonymized_at is null',
    '  and ((v.owner_phone is not null and c.phone = v.owner_phone) or (v.owner_email is not null and lower(c.email) = v.owner_email))',
    "  order by (c.source = 'najbyvanie-import') desc, c.created_at limit 1) own on true",
    'on conflict (source, source_id) do nothing;',
    '-- Opakovaný beh s čerstvou zálohou: nič, čo maklér v Rozii upravil, sa neprepíše. Dopĺňa sa len dvoje, a to len tam, kde je Rozia ešte v pôvodnom stave:',
    "-- (1) nábor, ktorý je v Rozii stále aktívny a v starom CRM je už predaný alebo prenajatý, sa archivuje;",
    '-- (2) nábor so zástupným majiteľom dostane skutočného klienta, ak ho originál pozná a v Rozii sa nájde podľa telefónu alebo e-mailu.',
    'update mandates m set status = \'archiv\', archived_at = now(), archive_reason = v.archive_reason',
    'from (values',
    syncRows.join(',\n') || "('x', 'x')",
    ') as v (source_id, archive_reason)',
    `where m.source = '${MANDATE_SOURCE}' and m.source_id = v.source_id and m.status = 'aktivny';`,
    'update mandates m set client_id = own.id',
    'from (values',
    rows.join(',\n'),
    ') as v (source_id, broker_email, title, transaction, property_type, address, asking_price, status, archive_reason, owner_phone, owner_email)',
    `join clients ph on ph.source = '${PLACEHOLDER_SOURCE}' and ph.source_id = v.broker_email`,
    'join lateral (select c.id from clients c where not c.is_placeholder and c.anonymized_at is null',
    '  and ((v.owner_phone is not null and c.phone = v.owner_phone) or (v.owner_email is not null and lower(c.email) = v.owner_email))',
    "  order by (c.source = 'najbyvanie-import') desc, c.created_at limit 1) own on true",
    `where m.source = '${MANDATE_SOURCE}' and m.source_id = v.source_id and m.client_id = ph.id;`,
    "-- Kontrola: select status, count(*) from mandates where source = 'najbyvanie-crm1' group by status;",
    'commit;',
    '',
  ].join('\n');
}
