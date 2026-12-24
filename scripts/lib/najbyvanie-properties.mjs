// Čisté funkcie na prenos nehnuteľností (n_properties → mandates) a rozbor dopytov (inquiries) z crm2 do CRM rozia.
// Bez prístupu k databáze, bez vedľajších účinkov. Do správy sa dávajú len počty, id riadkov crm2 sa nevypisujú
// a z číselníkov (kategórie, stavy, akcie) len ich názvy, ktoré nie sú osobné údaje.

const clean = (v) => String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
const truthy = (v) => ['1', 'true', 'yes', 'ano', 'áno'].includes(clean(v).toLowerCase());
const fold = (v) => clean(v).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const emailOk = (raw) => {
  const s = clean(raw).toLowerCase();
  return s.length <= 254 && /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/.test(s) ? s : null;
};

/** Stĺpce nehnuteľnosti, ktoré sa nikdy neprenášajú (provízie, obchod, surové dáta importu). Ak sú v exporte, ignorujú sa. */
export const PROPERTY_NEVER_IMPORT = [
  'data', 'selling_price', 'gross_reward', 'collaboration', 'collaboration_percent', 'tip', 'tip_percent', 'tip_name',
  'end_of_sale', 'end_of_sale_reason', 'note', 'description', 'owner_name', 'owner_phone', 'owner_email',
];

/** Stĺpce dopytu, ktoré sa nikdy neberú (voľný text môže obsahovať osobné údaje). */
export const INQUIRY_NEVER_IMPORT = ['note', 'description', 'message', 'text', 'name', 'surname', 'phone', 'email'];

/** Číselník crm2 (id → názov). Názov hľadá v stĺpcoch name, title, label, value, nazov. */
export function codebook(csv) {
  const map = new Map();
  for (const r of csv?.rows ?? []) {
    const id = clean(r.id);
    const name = clean(r.name ?? r.title ?? r.label ?? r.value ?? r.nazov ?? '');
    if (id) map.set(id, name);
  }
  return map;
}

/** Typ nehnuteľnosti rozia (byty, domy, pozemky, komercnepriestory, stavby) z názvu kategórie alebo podkategórie crm2. */
export function propertyTypeFrom(name) {
  const s = fold(name);
  if (!s) return null;
  if (/garsonk|apartman|\bbyt|izbov/.test(s)) return 'byty';
  if (/pozem|parcel|zahrad|orna|lesn|\bluk/.test(s)) return 'pozemky';
  if (/kancel|obchod|komerc|sklad|vyrob|prevadzk|restaur|predajn|priestor/.test(s)) return 'komercnepriestory';
  if (/hotel|penzion|areal|objekt|stavb|garaz|histor/.test(s)) return 'stavby';
  if (/\bdom|domy|vila|chat|chalup|rodinn|usadlost/.test(s)) return 'domy';
  return null;
}

/** Transakcia rozia z akcie crm2 (n_actions). Kúpa a iné vrátia null (rozia pozná len predaj a prenájom). */
export function transactionFrom(name) {
  const s = fold(name);
  if (/prenaj|najom/.test(s)) return 'prenajom';
  if (/predaj/.test(s)) return 'predaj';
  return null;
}

/** Stav náboru rozia zo stavu crm2 (n_statuses). Neznámy stav vráti null (import ho dá do archívu a spočíta). */
export function statusFrom(name) {
  const s = fold(name);
  if (/stiahnut|zrusen|ukoncen|neaktiv|archiv|exspir|vyprsa|nepredan/.test(s)) return 'archiv';
  if (/predan|zobchod|uzavret|realizovan/.test(s)) return 'predany';
  if (/aktiv|ponuk|inzer|rezerv|nov|predaj|v predaji|pripravuj/.test(s)) return 'aktivny';
  return null;
}

const price = (raw) => {
  const s = clean(raw).replace(/\s/g, '').replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return n > 0 && n < 1e10 ? n.toFixed(2) : null;
};

const TYPE_TITLE = { byty: 'Byt', domy: 'Dom', pozemky: 'Pozemok', komercnepriestory: 'Komerčný priestor', stavby: 'Stavba' };

const bump = (obj, key) => { obj[key] = (obj[key] ?? 0) + 1; };

/**
 * Rozbor exportu nehnuteľností. Vráti `records` (čo by sa vložilo do mandates) a `report` (len počty).
 * Nábor v rozia musí mať klienta. Väzbu berie zo stĺpca `client_id` v n_properties alebo z property_clients (property_id, client_id).
 * Klient musí byť medzi importovanými klientmi (`importedClients`: id v crm2 → e-mail vlastníka alebo null), inak sa nehnuteľnosť preskočí.
 * Bez makléra v rozia aj bez vlastníka klienta sa tiež preskočí (mandates.broker_id je povinný).
 */
export function analyzeProperties({
  properties, propertyClients, users, staffEmails = null, importedClients = new Map(),
  categories, subcategories, actions, statuses, districts,
}) {
  const cats = codebook(categories);
  const subs = codebook(subcategories);
  const acts = codebook(actions);
  const stats = codebook(statuses);
  const dists = codebook(districts);
  const userById = new Map((users?.rows ?? []).map((u) => [clean(u.id), u]));
  const staffSet = staffEmails ? new Set(staffEmails.map((e) => e.toLowerCase())) : null;
  const links = new Map();
  for (const r of propertyClients?.rows ?? []) {
    const p = clean(r.property_id);
    const c = clean(r.client_id);
    if (p && c) links.set(p, [...(links.get(p) ?? []), c]);
  }

  const report = {
    rows_total: properties.rows.length,
    skipped_no_id: 0, skipped_duplicate_id: 0, skipped_deleted: 0,
    skipped_no_client_link: 0, skipped_client_not_imported: 0, skipped_transaction_unknown: 0, skipped_no_broker: 0,
    to_import: 0,
    multiple_clients: 0,
    property_type_unknown: 0, price_missing: 0, address_missing: 0,
    broker_ok: 0, broker_empty: 0, broker_unknown: 0, broker_deleted: 0, broker_no_email: 0, broker_not_in_staff: 0,
    broker_fallback_client_owner: 0,
    by_status: {}, by_transaction: {}, by_property_type: {},
    unmapped_actions: {}, unmapped_statuses: {}, unmapped_categories: {},
    codebooks_loaded: { categories: cats.size, subcategories: subs.size, actions: acts.size, statuses: stats.size, districts: dists.size },
    client_link_source: properties.columns.includes('client_id') ? 'n_properties.client_id' : (propertyClients ? 'property_clients' : 'žiadna'),
    ignored_columns: properties.columns.filter((c) => PROPERTY_NEVER_IMPORT.includes(c)),
    missing_columns: ['id'].filter((c) => !properties.columns.includes(c)),
  };
  if (report.missing_columns.length > 0) return { records: [], report };

  const seen = new Set();
  const records = [];
  for (const row of properties.rows) {
    const id = clean(row.id);
    if (!id) { report.skipped_no_id += 1; continue; }
    if (seen.has(id)) { report.skipped_duplicate_id += 1; continue; }
    seen.add(id);
    if (truthy(row.deleted)) { report.skipped_deleted += 1; continue; }

    const clientIds = [...new Set([clean(row.client_id), ...(links.get(id) ?? [])].filter((c) => c && c !== '0'))];
    if (clientIds.length === 0) { report.skipped_no_client_link += 1; continue; }
    if (clientIds.length > 1) report.multiple_clients += 1;
    const clientId = clientIds.find((c) => importedClients.has(c));
    if (!clientId) { report.skipped_client_not_imported += 1; continue; }

    const agentId = clean(row.agent_id);
    let brokerEmail = null;
    if (!agentId || agentId === '0') report.broker_empty += 1;
    else {
      const u = userById.get(agentId);
      const e = u ? emailOk(u.email ?? '') : null;
      if (!u) report.broker_unknown += 1;
      else if (truthy(u.deleted)) report.broker_deleted += 1;
      else if (!e) report.broker_no_email += 1;
      else if (staffSet && !staffSet.has(e)) report.broker_not_in_staff += 1;
      else { brokerEmail = e; report.broker_ok += 1; }
    }
    if (!brokerEmail) {
      if (!importedClients.get(clientId)) { report.skipped_no_broker += 1; continue; }
      report.broker_fallback_client_owner += 1;
    }

    const actionRaw = clean(row.action ?? row.action_id);
    const actionName = acts.get(actionRaw) ?? actionRaw;
    const transaction = transactionFrom(actionName);
    if (!transaction) { report.skipped_transaction_unknown += 1; bump(report.unmapped_actions, actionName || '(prázdne)'); continue; }

    const catName = cats.get(clean(row.category_id)) ?? clean(row.category_id);
    const subName = subs.get(clean(row.subcategory_id)) ?? clean(row.subcategory_id);
    const propertyType = propertyTypeFrom(subName) ?? propertyTypeFrom(catName);
    if (!propertyType) { report.property_type_unknown += 1; bump(report.unmapped_categories, [catName, subName].filter(Boolean).join(' / ') || '(prázdne)'); }

    const statusRaw = clean(row.status ?? row.status_id);
    const statusName = stats.get(statusRaw) ?? statusRaw;
    let status = statusFrom(statusName);
    if (!status) { bump(report.unmapped_statuses, statusName || '(prázdne)'); status = 'archiv'; }

    const street = [clean(row.street), clean(row.street_number)].filter(Boolean).join(' ');
    const district = dists.get(clean(row.district_id)) ?? '';
    const city = clean(row.city);
    const addr = [street, city, district && district !== city ? district : ''].filter(Boolean).join(', ').slice(0, 300) || null;
    if (!addr) report.address_missing += 1;

    const asking = price(row.price);
    if (!asking) report.price_missing += 1;

    const title = (clean(row.title) || [TYPE_TITLE[propertyType] ?? 'Nehnuteľnosť', addr].filter(Boolean).join(', ')).slice(0, 200);

    bump(report.by_status, status);
    bump(report.by_transaction, transaction);
    bump(report.by_property_type, propertyType ?? '(neurčený)');
    records.push({
      source_id: id.slice(0, 40), client_source_id: clientId.slice(0, 40), broker_email: brokerEmail,
      title, transaction, property_type: propertyType, address: addr, asking_price: asking, status,
    });
  }
  report.to_import = records.length;
  return { records, report };
}

/**
 * Rozbor dopytov kupujúcich (inquiries). Rozia pre ne zatiaľ nemá tabuľku (mapovanie 2.4), preto sa len spočítajú:
 * koľko patrí importovaným klientom, koľko má makléra, rozdelenie podľa stavu a počet kategórií. Nič sa nezapisuje.
 */
export function analyzeInquiries({ inquiries, inquiryCategories, users, importedClients = new Map(), states, categories }) {
  const cats = codebook(categories);
  const st = codebook(states);
  const userById = new Map((users?.rows ?? []).map((u) => [clean(u.id), u]));
  const catCount = new Map();
  const catTypes = new Map();
  for (const r of inquiryCategories?.rows ?? []) {
    const i = clean(r.inquiry_id);
    if (!i) continue;
    catCount.set(i, (catCount.get(i) ?? 0) + 1);
    const cid = clean(r.category_id);
    const t = propertyTypeFrom(cats.get(cid) ?? '');
    if (t) { const set = catTypes.get(i) ?? new Set(); set.add(t); catTypes.set(i, set); }
  }
  const records = [];
  const report = {
    rows_total: inquiries.rows.length,
    skipped_no_id: 0, skipped_duplicate_id: 0, skipped_deleted: 0,
    usable: 0,
    client_imported: 0, client_not_imported: 0, client_empty: 0,
    broker_ok: 0, broker_empty: 0, broker_unknown: 0, broker_deleted: 0,
    with_categories: 0, categories_total: 0,
    by_state: {},
    ignored_columns: inquiries.columns.filter((c) => INQUIRY_NEVER_IMPORT.includes(c)),
    missing_columns: ['id'].filter((c) => !inquiries.columns.includes(c)),
    to_import: 0, skipped_no_client: 0,
    target_table: 'buyer_inquiries',
  };
  if (report.missing_columns.length > 0) return { report, records };
  const seen = new Set();
  for (const row of inquiries.rows) {
    const id = clean(row.id);
    if (!id) { report.skipped_no_id += 1; continue; }
    if (seen.has(id)) { report.skipped_duplicate_id += 1; continue; }
    seen.add(id);
    if (truthy(row.deleted)) { report.skipped_deleted += 1; continue; }
    report.usable += 1;
    const c = clean(row.client_id);
    if (!c || c === '0') report.client_empty += 1;
    else if (importedClients.has(c)) report.client_imported += 1;
    else report.client_not_imported += 1;
    const a = clean(row.agent_id);
    const u = userById.get(a);
    if (!a || a === '0') report.broker_empty += 1;
    else if (!u) report.broker_unknown += 1;
    else if (truthy(u.deleted)) report.broker_deleted += 1;
    else report.broker_ok += 1;
    const n = catCount.get(id) ?? 0;
    if (n > 0) report.with_categories += 1;
    report.categories_total += n;
    const sRaw = clean(row.state_id ?? row.status);
    const stateName = st.get(sRaw) || sRaw || '(prázdny)';
    bump(report.by_state, stateName);
    if (!c || !importedClients.has(c)) { report.skipped_no_client += 1; continue; }
    const f = fold(stateName);
    const status = /uzavret|zrusen|ukoncen|neaktiv|zobchod|splnen/.test(f) ? 'uzavrety' : /aktiv|nov|rozpracov|otvoren/.test(f) ? 'aktivny' : 'iny';
    records.push({
      source_id: id.slice(0, 40), client_source_id: c.slice(0, 40),
      broker_email: u && !truthy(u.deleted) ? emailOk(u.email ?? '') : null,
      status, state_label: stateName.slice(0, 80), categories: [...(catTypes.get(id) ?? [])].sort(),
    });
  }
  report.to_import = records.length;
  return { report, records };
}

const lit = (v) => (v == null ? 'null' : `'${String(v).replace(/'/g, "''")}'`);

/**
 * SQL na vloženie nehnuteľností ako náborov. Spúšťa sa PO vložení klientov (v tom istom súbore).
 * Klienta hľadá podľa (najbyvanie-import, id klienta v crm2), makléra podľa e-mailu v staff, inak vezme vlastníka klienta.
 * Riadky bez klienta alebo bez makléra sa nevložia (mandates.client_id a broker_id sú povinné). Opakovanie nič nezdvojí.
 */
export function buildMandatesSql(records, { batchId } = {}) {
  if (records.length === 0) return '-- Nábory: nič na vloženie.\n';
  const rows = records.map((r) => `(${[
    lit(r.source_id), lit(r.client_source_id), lit(r.broker_email), lit(r.title), lit(r.transaction),
    lit(r.property_type), lit(r.address), lit(r.asking_price), lit(r.status),
  ].join(', ')})`);
  return [
    `-- Nábory z crm2 (n_properties): ${records.length} riadkov na vloženie.`,
    ...(batchId ? [`-- Vrátenie náborov (pred vrátením klientov): delete from mandates m using clients c where m.client_id = c.id and m.source = 'najbyvanie-import' and c.import_batch_id = '${batchId}';`] : []),
    'insert into mandates (source, source_id, client_id, broker_id, branch_id, title, transaction, property_type, address, asking_price, status, archived_at, archive_reason)',
    "select 'najbyvanie-import', v.source_id, c.id, coalesce(s.id, c.owner_id), coalesce(s.branch_id, c.branch_id), v.title, v.transaction, v.property_type,",
    "       v.address, v.asking_price::numeric, v.status, case when v.status = 'archiv' then now() end, case when v.status = 'archiv' then 'Import z crm2' end",
    'from (values',
    rows.join(',\n'),
    ') as v (source_id, client_source_id, broker_email, title, transaction, property_type, address, asking_price, status)',
    "join clients c on c.source = 'najbyvanie-import' and c.source_id = v.client_source_id",
    'left join lateral (select id, branch_id from staff where lower(email) = v.broker_email and active limit 1) s on true',
    'where coalesce(s.id, c.owner_id) is not null',
    'on conflict (source, source_id) do nothing;',
    "-- Kontrola: select status, count(*) from mandates where source = 'najbyvanie-import' group by status;",
    `-- Ak je počet menší ako ${records.length}, chýba klient alebo maklér (klient bez vlastníka a maklér nie je v Tíme). Po pozvaní maklérov spusti súbor znova.`,
    '',
  ].join('\n');
}

/**
 * SQL na vloženie dopytov kupujúcich do buyer_inquiries (migrácia 0037). Klienta hľadá podľa (najbyvanie-import, id klienta v crm2),
 * preto stačí, že klienti už sú v databáze (aj z predošlej dávky). Maklér sa berie z e-mailu v staff, inak sa nechá prázdny.
 * Opakovanie nič nezdvojí. `batchId` umožní vrátiť len dopyty: delete from buyer_inquiries where import_batch_id = '…'.
 */
export function buildInquiriesSql(records, { batchId } = {}) {
  if (batchId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(batchId)) throw new Error('Neplatné id dávky');
  if (records.length === 0) return '-- Dopyty: nič na vloženie.\n';
  const arr = (a) => `array[${a.map(lit).join(', ')}]::text[]`;
  const rows = records.map((r) => `(${[lit(r.source_id), lit(r.client_source_id), lit(r.broker_email), lit(r.status), lit(r.state_label), arr(r.categories)].join(', ')})`);
  return [
    `-- Dopyty kupujúcich z crm2: ${records.length} riadkov na vloženie (vyžaduje migráciu 0037).`,
    ...(batchId ? [`-- Vrátenie dopytov: delete from buyer_inquiries where import_batch_id = '${batchId}';`] : []),
    'insert into buyer_inquiries (source, source_id, client_id, broker_id, status, state_label, categories, import_batch_id)',
    `select 'najbyvanie-import', v.source_id, c.id, (select s.id from staff s where lower(s.email) = v.broker_email and s.active limit 1), v.status, v.state_label, v.categories, ${batchId ? `'${batchId}'::uuid` : 'null'}`,
    'from (values',
    rows.join(',\n'),
    ') as v (source_id, client_source_id, broker_email, status, state_label, categories)',
    "join clients c on c.source = 'najbyvanie-import' and c.source_id = v.client_source_id and c.anonymized_at is null",
    'on conflict (source, source_id) do nothing;',
    "-- Kontrola: select status, count(*) from buyer_inquiries group by status;",
    `-- Ak je počet menší ako ${records.length}, chýba klient (zmazaný, zrušený alebo anonymizovaný).`,
    '',
  ].join('\n');
}

/** Stĺpce obchodu, ktoré sa nikdy neprenášajú (peniaze). */
export const TRANSACTION_NEVER_IMPORT = ['commission', 'netto_reward', 'applied_coefficient', 'gross_reward', 'selling_price'];

/** `closed` v crm2 môže byť príznak (0/1) alebo dátum; prázdne, 0 a 0000-00-00 = neuzavretý. */
export function closedState(raw) {
  const s = clean(raw);
  if (!s || s === '0' || /^0000-00-00/.test(s)) return 'otvoreny';
  if (/^(1|true|yes|ano|áno)$/i.test(s)) return 'uzavrety';
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return 'uzavrety';
  return 'neznamy';
}

/**
 * Rozbor obchodov (transactions) z crm2. Rozia z nich NEVYTVÁRA záznamy (obchod bez klienta sa nedá založiť a počty minulých
 * predajov sú nahraté ručne v staff_profiles.past_closed_cases, 0069). Výstup sú počty podľa makléra na kontrolu týchto čísel:
 * uzavreté obchody a súčet sale_count (čiastočný predaj = menej ako 1). Nič osobné sa nečíta ani nevypisuje.
 * @returns {{ report: object, byBroker: Map<string, {rows: number, closed: number, sale_sum: number}> }}
 */
export function analyzeTransactions({ transactions, users, types, saleType = /provizi|predaj|prenaj/ }) {
  const typeNames = codebook(types);
  const userById = new Map((users?.rows ?? []).map((u) => [clean(u.id), u]));
  const byBroker = new Map();
  const report = {
    rows_total: transactions.rows.length, skipped_duplicate_id: 0,
    closed_values: { otvoreny: 0, uzavrety: 0, neznamy: 0 },
    by_type: {}, broker_empty: 0, broker_unknown: 0, broker_deleted: 0,
    closed_total: 0, sale_sum_closed: 0, sale_count_missing: 0, closed_other_types: 0,
    ignored_columns: transactions.columns.filter((c) => TRANSACTION_NEVER_IMPORT.includes(c)),
    missing_columns: ['id', 'agent_id', 'closed'].filter((c) => !transactions.columns.includes(c)),
  };
  if (report.missing_columns.length > 0) return { report, byBroker };
  const seen = new Set();
  for (const row of transactions.rows) {
    const id = clean(row.id);
    if (!id || seen.has(id)) { report.skipped_duplicate_id += 1; continue; }
    seen.add(id);
    const state = closedState(row.closed);
    report.closed_values[state] += 1;
    bump(report.by_type, typeNames.get(clean(row.type_id)) || clean(row.type_id) || '(bez typu)');
    const a = clean(row.agent_id);
    const u = userById.get(a);
    let key = null;
    if (!a || a === '0') report.broker_empty += 1;
    else if (!u) report.broker_unknown += 1;
    else if (truthy(u.deleted)) report.broker_deleted += 1;
    else key = emailOk(u.email ?? '');
    const g = byBroker.get(key ?? '(bez makléra)') ?? { rows: 0, closed: 0, sale_sum: 0 };
    g.rows += 1;
    const typeName = typeNames.get(clean(row.type_id)) ?? '';
    const isSale = !typeNames.size || saleType.test(fold(typeName));
    if (state === 'uzavrety' && !isSale) report.closed_other_types += 1;
    if (state === 'uzavrety' && isSale) {
      let sc = Number(clean(row.sale_count).replace(',', '.'));
      if (!Number.isFinite(sc) || clean(row.sale_count) === '') { report.sale_count_missing += 1; sc = 1; }
      g.closed += 1; g.sale_sum += sc;
      report.closed_total += 1; report.sale_sum_closed += sc;
    }
    byBroker.set(key ?? '(bez makléra)', g);
  }
  return { report, byBroker };
}

/**
 * Spárovanie nehnuteľností z crm2 s Inzerátmi v Rozii (crm_listings, source = 'realitynb'): podľa object_id alebo podľa
 * čísla v adrese `/detail/<ID>/` (stĺpec url). `listings` = riadky (source_id, broker_email). Vráti len počty a rozdelenie
 * podľa makléra, ktorého má inzerát v Rozii (to je záložná cesta, ak crm2 maklérov nehnuteľností nepozná).
 */
export function matchListings({ properties, listings }) {
  const byId = new Map((listings?.rows ?? []).map((l) => [clean(l.source_id), clean(l.broker_email).toLowerCase() || null]));
  const report = { properties: 0, matched_object_id: 0, matched_url: 0, unmatched: 0, matched_with_broker: 0, by_broker: {} };
  for (const row of properties.rows) {
    if (truthy(row.deleted)) continue;
    report.properties += 1;
    let hit = null;
    const oid = clean(row.object_id);
    if (oid && byId.has(oid)) { hit = oid; report.matched_object_id += 1; }
    else {
      const m = /\/detail\/(\d+)/.exec(clean(row.url));
      if (m && byId.has(m[1])) { hit = m[1]; report.matched_url += 1; }
    }
    if (!hit) { report.unmatched += 1; continue; }
    const b = byId.get(hit);
    if (b) { report.matched_with_broker += 1; bump(report.by_broker, b); }
  }
  return report;
}
