// Čisté funkcie na prenos klientov z crm2 (kópia CRM NajBývania) do CRM rozia. Bez prístupu k databáze, bez vedľajších účinkov.
// Používa ich scripts/import-najbyvanie.mjs a testy. Do výstupov (správa, chyby) sa NIKDY nedávajú hodnoty z údajov, len počty a názvy stĺpcov.

/** Stĺpce, ktoré sa do rozia nikdy neprenášajú (citlivé alebo nepotrebné). Ak sú v exporte, skript ich ignoruje a upozorní. */
export const NEVER_IMPORT = [
  'document_type', 'document_number', 'note', 'email_send', 'newsletter', 'job_position',
  'postal_street', 'postal_city', 'postal_zip', 'same_postal_address', 'canceled_reason',
];

const COMPANY_COLUMNS = ['is_company', 'company', 'ico', 'dic', 'ic_dph'];

/** Jednoduchý parser CSV (RFC 4180): úvodzovky, zdvojené úvodzovky, nové riadky v poliach, BOM, oddeľovač , alebo ; (zistí sa z hlavičky). */
export function parseCsv(text) {
  const src = String(text).replace(/^﻿/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] ?? '';
  const delimiter = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') { field += '"'; i += 1; } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i += 1;
      row.push(field); field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += ch;
  }
  if (field !== '' || row.length > 0) { row.push(field); if (row.length > 1 || row[0] !== '') rows.push(row); }
  const [header = [], ...body] = rows;
  const names = header.map((h) => h.trim().toLowerCase());
  return {
    columns: names,
    rows: body.map((r) => Object.fromEntries(names.map((n, idx) => [n, (r[idx] ?? '').trim()]))),
  };
}

const clean = (v) => String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
const truthy = (v) => ['1', 'true', 'yes', 'ano', 'áno'].includes(clean(v).toLowerCase());

/** Telefón na tvar +421XXXXXXXXX (alebo +kód a číslice pre zahraničie). Neplatné alebo prázdne vráti null. */
export function normalizePhone(raw) {
  let s = clean(raw).replace(/[^\d+]/g, '');
  if (!s) return null;
  if (s.startsWith('00')) s = `+${s.slice(2)}`;
  if (s.startsWith('+')) {
    const digits = s.slice(1).replace(/\+/g, '');
    if (digits.startsWith('421')) return /^421\d{9}$/.test(digits) ? `+${digits}` : null;
    return /^\d{8,15}$/.test(digits) ? `+${digits}` : null;
  }
  s = s.replace(/\+/g, '');
  if (/^0\d{9}$/.test(s)) return `+421${s.slice(1)}`;
  if (/^421\d{9}$/.test(s)) return `+${s}`;
  return null;
}

export function normalizeEmail(raw) {
  const s = clean(raw).toLowerCase();
  return s.length <= 254 && /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/.test(s) ? s : null;
}

/** Dátum narodenia len ak je platný a rozumný (crm2 má aj 0000-00-00). */
export function normalizeBirthDate(raw, today = new Date()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(clean(raw));
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  if (y < 1900 || dt > today) return null;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

const digitsOnly = (raw, min, max) => {
  const d = clean(raw).replace(/\s/g, '');
  return /^\d+$/.test(d) && d.length >= min && d.length <= max ? d : null;
};

export function fullName(row) {
  const company = clean(row.company);
  if (truthy(row.is_company) && company) return company.slice(0, 200);
  return `${clean(row.name)} ${clean(row.surname)}`.trim().slice(0, 200);
}

export function address(row) {
  const street = clean(row.street);
  const town = `${clean(row.zip)} ${clean(row.city)}`.trim();
  return [street, town].filter(Boolean).join(', ').slice(0, 300) || null;
}

const emailOf = (u) => normalizeEmail(u.email ?? u.e_mail ?? u.email_work ?? '');

/**
 * Rozbor exportu klientov. Vráti `records` (čo by sa vložilo) a `report` (len počty a názvy stĺpcov).
 * @param {{clients: {columns: string[], rows: object[]}, users?: {rows: object[]}, staffEmails?: string[] | null, withCompany?: boolean}} input
 */
export function analyzeClients({ clients, users, staffEmails = null, withCompany = false }) {
  const userById = new Map((users?.rows ?? []).map((u) => [clean(u.id), u]));
  const staffSet = staffEmails ? new Set(staffEmails.map((e) => e.toLowerCase())) : null;
  const report = {
    rows_total: clients.rows.length,
    skipped_deleted: 0, skipped_canceled: 0, skipped_no_name: 0, skipped_no_id: 0, skipped_duplicate_id: 0,
    to_import: 0,
    with_phone: 0, phone_empty: 0, phone_invalid: 0,
    with_email: 0, email_empty: 0, email_invalid: 0,
    with_birth_date: 0, birth_date_invalid: 0,
    without_contact: 0,
    possible_duplicates_phone: 0, possible_duplicates_email: 0,
    owner_agent_empty: 0, owner_agent_unknown: 0, owner_agent_deleted: 0, owner_agent_no_email: 0, owner_not_in_staff: 0, owner_ok: 0,
    companies: 0, company_columns_imported: Boolean(withCompany),
    by_state_id: {},
    ignored_sensitive_columns: clients.columns.filter((c) => NEVER_IMPORT.includes(c)),
    missing_columns: ['id', 'name', 'surname'].filter((c) => !clients.columns.includes(c)),
  };
  if (report.missing_columns.length > 0) return { records: [], report };

  const seenId = new Set();
  const phones = new Map();
  const emails = new Map();
  const records = [];
  for (const row of clients.rows) {
    const id = clean(row.id);
    if (!id) { report.skipped_no_id += 1; continue; }
    if (seenId.has(id)) { report.skipped_duplicate_id += 1; continue; }
    seenId.add(id);
    if (truthy(row.deleted)) { report.skipped_deleted += 1; continue; }
    if (truthy(row.canceled)) { report.skipped_canceled += 1; continue; }
    const name = fullName(row);
    if (!name) { report.skipped_no_name += 1; continue; }

    const phoneRaw = clean(row.phone);
    const phone = normalizePhone(phoneRaw);
    if (!phoneRaw) report.phone_empty += 1; else if (!phone) report.phone_invalid += 1; else report.with_phone += 1;
    const emailRaw = clean(row.email);
    const email = normalizeEmail(emailRaw);
    if (!emailRaw) report.email_empty += 1; else if (!email) report.email_invalid += 1; else report.with_email += 1;
    if (!phone && !email) report.without_contact += 1;
    if (phone) { if (phones.has(phone)) report.possible_duplicates_phone += 1; phones.set(phone, true); }
    if (email) { if (emails.has(email)) report.possible_duplicates_email += 1; emails.set(email, true); }

    const birthRaw = clean(row.date_of_birth);
    const birth = normalizeBirthDate(birthRaw);
    if (birth) report.with_birth_date += 1; else if (birthRaw && !/^0000/.test(birthRaw)) report.birth_date_invalid += 1;

    const agentId = clean(row.agent_id);
    let ownerEmail = null;
    if (!agentId || agentId === '0') report.owner_agent_empty += 1;
    else {
      const u = userById.get(agentId);
      if (!u) report.owner_agent_unknown += 1;
      else if (truthy(u.deleted)) report.owner_agent_deleted += 1;
      else if (!emailOf(u)) report.owner_agent_no_email += 1;
      else if (staffSet && !staffSet.has(emailOf(u))) report.owner_not_in_staff += 1;
      else { ownerEmail = emailOf(u); report.owner_ok += 1; }
    }

    const state = clean(row.state_id) || '(prázdny)';
    report.by_state_id[state] = (report.by_state_id[state] ?? 0) + 1;

    const record = {
      source_id: id.slice(0, 40), full_name: name, phone, email, address: address(row), birth_date: birth, owner_email: ownerEmail,
      company: null,
    };
    if (truthy(row.is_company)) report.companies += 1;
    if (withCompany && COMPANY_COLUMNS.some((c) => clients.columns.includes(c))) {
      record.company = {
        is_company: truthy(row.is_company),
        company_name: clean(row.company).slice(0, 200) || null,
        ico: digitsOnly(row.ico, 6, 10),
        dic: digitsOnly(row.dic, 8, 12),
        ic_dph: /^[A-Z]{2}\d{8,12}$/.test(clean(row.ic_dph).replace(/\s/g, '').toUpperCase()) ? clean(row.ic_dph).replace(/\s/g, '').toUpperCase() : null,
      };
    }
    records.push(record);
  }
  report.to_import = records.length;
  return { records, report };
}

const lit = (v) => (v == null ? 'null' : `'${String(v).replace(/'/g, "''")}'`);
const bool = (v) => (v ? 'true' : 'false');

/**
 * SQL na vloženie (idempotentné podľa (source, source_id): opakovanie nič nezdvojí ani neprepíše).
 * Vlastníka a pobočku vezme zo staff podľa e-mailu makléra; bez zhody ostane klient bez vlastníka a ide na pridelenie.
 * Súbor obsahuje osobné údaje: patrí mimo repa a po použití sa maže.
 */
export function buildSql(records, { batchId, withCompany = false, generatedAt = new Date() }) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(batchId)) throw new Error('Neplatné id dávky');
  const head = [
    '-- Import klientov z crm2 do CRM rozia. OBSAHUJE OSOBNÉ ÚDAJE: nepatrí do repa ani do chatu, po použití zmazať.',
    `-- Dávka ${batchId}, vygenerované ${generatedAt.toISOString().slice(0, 10)}, riadkov ${records.length}.`,
    '-- Spusti NAJPRV na stagingu (Supabase SQL Editor). Opakované spustenie nič nezdvojí (unique source + source_id).',
    `-- Vrátenie dávky: delete from clients c where c.import_batch_id = '${batchId}' and not exists (select 1 from mandates m where m.client_id = c.id) and not exists (select 1 from valuations v where v.client_id = c.id);`,
    'begin;',
  ];
  const cols = ['source', 'source_id', 'full_name', 'phone', 'email', 'address', 'birth_date', 'owner_id', 'branch_id', 'import_batch_id'];
  if (withCompany) cols.push('is_company', 'company_name', 'ico', 'dic', 'ic_dph');
  const lines = records.map((r) => {
    const owner = r.owner_email
      ? `(select id from staff where lower(email) = ${lit(r.owner_email)} and active limit 1)`
      : 'null';
    const branch = r.owner_email
      ? `(select branch_id from staff where lower(email) = ${lit(r.owner_email)} and active limit 1)`
      : 'null';
    const vals = [
      "'najbyvanie-import'", lit(r.source_id), lit(r.full_name), lit(r.phone), lit(r.email), lit(r.address),
      r.birth_date ? `${lit(r.birth_date)}::date` : 'null', owner, branch, `'${batchId}'::uuid`,
    ];
    if (withCompany) {
      const c = r.company ?? { is_company: false, company_name: null, ico: null, dic: null, ic_dph: null };
      vals.push(bool(c.is_company), lit(c.company_name), lit(c.ico), lit(c.dic), lit(c.ic_dph));
    }
    return `(${vals.join(', ')})`;
  });
  const body = lines.length === 0 ? [] : [
    `insert into clients (${cols.join(', ')}) values`,
    `${lines.join(',\n')}`,
    'on conflict (source, source_id) do nothing;',
  ];
  return [...head, ...body, 'commit;', ''].join('\n');
}
