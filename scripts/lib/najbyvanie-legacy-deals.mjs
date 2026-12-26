// Ukončené obchody zo zálohy ORIGINÁLNEHO starého CRM → tabuľka legacy_deals (migrácia 0087, len na zobrazenie). Čisté funkcie.
// `closed` v starom CRM = dátum ukončenia predaja (overené na zálohe z 24. 12.: vyplnené práve vtedy, keď má nehnuteľnosť end_of_sale = 1).
// Údaj o vyplatení v starom CRM neexistuje, preto sa nič nenačíta ako vyplatené. Otvorené obchody (closed prázdne) sa nepreberajú.
import { closedState, codebook } from './najbyvanie-properties.mjs';
import { normalizeEmail } from './najbyvanie-clients.mjs';

const clean = (v) => String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
const truthy = (v) => ['1', 'true', 'yes', 'ano', 'áno'].includes(clean(v).toLowerCase());
const fold = (v) => clean(v).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const lit = (v) => (v == null ? 'null' : `'${String(v).replace(/'/g, "''")}'`);
const bump = (o, k, n = 1) => { o[k] = (o[k] ?? 0) + n; };
const num = (raw) => { const n = Number(clean(raw).replace(/\s/g, '').replace(',', '.')); return Number.isFinite(n) ? n : null; };

export const DEAL_SOURCE = 'najbyvanie-crm1';

export function dealKind(typeName) {
  const s = fold(typeName);
  if (/provizi/.test(s)) return 'provizia';
  if (/mentor/.test(s)) return 'mentorstvo';
  if (/pobocky|pobocka/.test(s)) return 'bonus_pobocky';
  if (/regi/.test(s)) return 'bonus_regionu';
  return 'ine';
}

/**
 * @param transactions riadky transactions.csv (stĺpce id, type_id, property_id, agent_id, sale_count, closed, netto_reward, applied_coefficient)
 * @param properties riadky n_properties.csv (len na názov)
 * @param aliases Map e-mail v starom CRM → e-mail zamestnanca v Rozii
 * @param staffEmails e-maily zamestnancov Rozie (voliteľné)
 */
export function analyzeLegacyDeals({ transactions, types, users, properties, aliases = new Map(), staffEmails = null }) {
  const missing = ['id', 'agent_id', 'closed', 'netto_reward'].filter((c) => !transactions.columns.includes(c));
  const report = {
    rows_total: transactions.rows.length, open_skipped: 0, unknown_closed: 0, skipped_no_amount: 0, skipped_no_broker: 0, skipped_not_in_staff: 0,
    to_import: 0, by_kind: {}, by_broker: {}, skipped_brokers: {}, sale_count_by_broker: {}, missing_columns: missing,
  };
  if (missing.length) return { records: [], report };
  const typeNames = codebook(types);
  const userById = new Map((users?.rows ?? []).map((u) => [clean(u.id), u]));
  const propTitle = new Map((properties?.rows ?? []).map((p) => [clean(p.id), clean(p.title)]));
  const staffSet = staffEmails ? new Set(staffEmails.map((e) => e.toLowerCase())) : null;
  const seen = new Set();
  const records = [];
  for (const row of transactions.rows) {
    const id = clean(row.id);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const state = closedState(row.closed);
    if (state === 'otvoreny') { report.open_skipped += 1; continue; }
    const dateMatch = clean(row.closed).match(/^(\d{4}-\d{2}-\d{2})/);
    if (state !== 'uzavrety' || !dateMatch) { report.unknown_closed += 1; continue; }
    const amount = num(row.netto_reward);
    if (amount == null) { report.skipped_no_amount += 1; continue; }
    const u = userById.get(clean(row.agent_id));
    let email = u && !truthy(u.deleted) ? normalizeEmail(u.email ?? '') : null;
    if (email && aliases.has(email)) email = aliases.get(email);
    if (!email) { report.skipped_no_broker += 1; bump(report.skipped_brokers, '(zmazaný alebo neznámy maklér)'); continue; }
    if (staffSet && !staffSet.has(email)) { report.skipped_not_in_staff += 1; bump(report.skipped_brokers, email); continue; }
    const kind = dealKind(typeNames.get(clean(row.type_id)) ?? '');
    const share = num(row.applied_coefficient);
    const saleCount = num(row.sale_count) ?? 0;
    const prop = clean(row.property_id);
    records.push({
      source_id: id.slice(0, 40), property_source_id: prop || null, broker_email: email, kind,
      title: (propTitle.get(prop) || null)?.slice(0, 200) ?? null, amount: amount.toFixed(2),
      share: share != null && share >= 0 && share < 10 ? share.toFixed(4) : null,
      sale_count: Math.min(Math.max(saleCount, 0), 99).toFixed(1), closed_at: dateMatch[1],
    });
    bump(report.by_kind, kind); bump(report.by_broker, email);
    if (kind === 'provizia') bump(report.sale_count_by_broker, email, saleCount);
  }
  report.to_import = records.length;
  return { records, report };
}

/** SQL: idempotentné (unique source, source_id). Nábor sa páruje podľa id nehnuteľnosti (mandates.source = najbyvanie-crm1). Vyžaduje migráciu 0087. */
export function buildLegacyDealsSql(records, { batchId }) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(batchId)) throw new Error('batchId musí byť UUID');
  const rows = records.map((r) => `(${[r.source_id, r.property_source_id, r.broker_email, r.kind, r.title, r.amount, r.share, r.sale_count, r.closed_at].map(lit).join(', ')})`);
  return [
    '-- Ukončené obchody zo starého CRM (len na zobrazenie). OBSAHUJE PROVÍZIE: nepatrí do repa ani do chatu, po použití zmazať.',
    `-- Dávka ${batchId}: ${records.length} riadkov. Vyžaduje migráciu 0087. Nič sa nepočíta do úrovní ani výplat.`,
    `-- Vrátenie: delete from legacy_deals where source = '${DEAL_SOURCE}' and import_batch_id = '${batchId}';`,
    'begin;',
    'insert into legacy_deals (source, source_id, property_source_id, mandate_id, broker_id, kind, title, amount, share, sale_count, closed_at, import_batch_id)',
    `select '${DEAL_SOURCE}', v.source_id, v.property_source_id, m.id, s.id, v.kind, v.title, v.amount::numeric, v.share::numeric, v.sale_count::numeric, v.closed_at::date, '${batchId}'::uuid`,
    'from (values',
    rows.join(',\n') || "('x', null, 'x', 'ine', null, '0', null, '0', '2000-01-01')",
    ') as v (source_id, property_source_id, broker_email, kind, title, amount, share, sale_count, closed_at)',
    'join staff s on lower(s.email) = v.broker_email and s.active',
    `left join mandates m on m.source = '${DEAL_SOURCE}' and m.source_id = v.property_source_id`,
    ...(records.length ? [] : ["where false"]),
    'on conflict (source, source_id) do nothing;',
    "-- Kontrola: select kind, count(*), sum(amount) from legacy_deals group by kind;",
    'commit;',
    '',
  ].join('\n');
}
