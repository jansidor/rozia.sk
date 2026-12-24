// Porovnanie exportu zo starého CRM (crm2) s tým, čo je v Rozii: podľa makléra a druhu záznamu.
// Čisté funkcie bez prístupu k databáze. Vstupom sú výsledky analyzeClients / analyzeProperties / analyzeInquiries
// (čo sa MÁ načítať) a zoznam, čo v Rozii JE (entity, source_id, broker_email z SQL v docs/crm2-import.md).
// Výstup obsahuje len počty podľa makléra (e-mail zamestnanca), id záznamov len na požiadanie.

const clean = (v) => String(v ?? '').trim();
const truthy = (v) => ['1', 'true', 'yes', 'ano', 'áno'].includes(clean(v).toLowerCase());
export const NO_BROKER = '(bez makléra)';
export const ENTITIES = ['clients', 'mandates', 'inquiries'];

const emailOf = (u) => clean(u?.email ?? '').toLowerCase() || null;

/** Makléra podľa agent_id z users.csv; neznámy, zmazaný alebo prázdny → NO_BROKER. */
export function brokerOf(agentId, users) {
  const a = clean(agentId);
  if (!a || a === '0') return NO_BROKER;
  const u = (users?.rows ?? []).find((r) => clean(r.id) === a);
  if (!u || truthy(u.deleted)) return NO_BROKER;
  return emailOf(u) ?? NO_BROKER;
}

const inc = (o, k, n = 1) => { o[k] = (o[k] ?? 0) + n; };

/**
 * Rozdelí surové riadky starého CRM na „načíta sa“ a „nenačíta sa + dôvod“.
 * @param rows riadky CSV (id, agent_id, deleted, ...)
 * @param importedIds Set source_id, ktoré importér naozaj zaradil (records)
 * @param reasonOf (row) => dôvod preskočenia (text) pre riadok, ktorý importér nezaradil
 * @param brokerFor (row) => e-mail makléra, ktorý sa naozaj použije (napr. vlastník klienta, keď nehnuteľnosť nemá makléra)
 */
export function classify(rows, importedIds, users, reasonOf, brokerFor = null) {
  const out = new Map(); // broker → {total, expected, skipped:{dôvod:n}, ids:Set}
  const get = (b) => {
    if (!out.has(b)) out.set(b, { total: 0, expected: 0, skipped: {}, ids: new Set() });
    return out.get(b);
  };
  for (const row of rows) {
    const id = clean(row.id);
    if (!id) continue;
    const b = (importedIds.has(id) && brokerFor?.(row)) || brokerOf(row.agent_id, users);
    const g = get(b);
    g.total += 1;
    if (importedIds.has(id)) { g.expected += 1; g.ids.add(id); }
    else inc(g.skipped, reasonOf(row) || 'iný dôvod');
  }
  return out;
}

/** Dôvody preskočenia klienta (poradie rovnaké ako v analyzeClients). */
export const clientReason = (row) => {
  if (truthy(row.deleted)) return 'zmazaný v starom CRM';
  if (truthy(row.canceled)) return 'zrušený v starom CRM';
  if (!`${clean(row.name)} ${clean(row.surname)}`.trim() && !clean(row.company)) return 'bez mena';
  return 'duplicitné id';
};

/** Dôvod preskočenia nehnuteľnosti; `ctx` = {linkOf: Map id→[client ids], importedClients: Set}. */
export const propertyReason = (ctx) => (row) => {
  if (truthy(row.deleted)) return 'zmazaná v starom CRM';
  const links = [clean(row.client_id), ...(ctx.linkOf.get(clean(row.id)) ?? [])].filter((c) => c && c !== '0');
  if (links.length === 0) return 'bez väzby na klienta';
  if (!links.some((c) => ctx.importedClients.has(c))) return 'klient sa nenačítal';
  return 'chýba maklér alebo neznáma akcia (kúpa)';
};

export const inquiryReason = (importedClients) => (row) => {
  if (truthy(row.deleted)) return 'zmazaný v starom CRM';
  const c = clean(row.client_id);
  if (!c || c === '0') return 'bez klienta';
  if (!importedClients.has(c)) return 'klient sa nenačítal';
  return 'iný dôvod';
};

/**
 * Porovná očakávané (z exportu) s Rozia (entity, source_id, broker_email).
 * Vráti riadky podľa makléra a druhu: crm_total, expected, in_rozia, missing, extra, broker_differs, skipped.
 */
export function compare(expected, rozia) {
  const rows = [];
  for (const entity of ENTITIES) {
    const exp = expected[entity] ?? new Map();
    const inRozia = new Map(); // source_id → broker
    for (const r of rozia) if (r.entity === entity) inRozia.set(clean(r.source_id), clean(r.broker_email).toLowerCase() || NO_BROKER);
    const expIds = new Map(); // id → broker
    for (const [b, g] of exp) for (const id of g.ids) expIds.set(id, b);
    const brokers = new Set([...exp.keys(), ...[...inRozia.values()]]);
    for (const b of [...brokers].sort()) {
      const g = exp.get(b) ?? { total: 0, expected: 0, skipped: {}, ids: new Set() };
      const mine = [...inRozia].filter(([, br]) => br === b).map(([id]) => id);
      const missing = [...g.ids].filter((id) => !inRozia.has(id));
      const extra = mine.filter((id) => !expIds.has(id));
      const differs = [...g.ids].filter((id) => inRozia.has(id) && inRozia.get(id) !== b);
      rows.push({
        entity, broker: b, crm_total: g.total, expected: g.expected, in_rozia: mine.length,
        missing: missing.length, extra: extra.length, broker_differs: differs.length, skipped: g.skipped,
        missing_ids: missing, extra_ids: extra, differs_ids: differs,
      });
    }
  }
  return rows;
}

/** Textová tabuľka pre konzolu. */
export function formatTable(rows, { listIds = false } = {}) {
  const lines = [];
  for (const entity of ENTITIES) {
    const part = rows.filter((r) => r.entity === entity);
    if (part.length === 0) continue;
    lines.push(`\n== ${{ clients: 'Klienti', mandates: 'Nehnuteľnosti (nábory)', inquiries: 'Dopyty' }[entity]} ==`);
    lines.push('maklér | v starom CRM | má sa načítať | v Rozii | chýba | navyše | iný maklér | nenačíta sa (dôvod)');
    for (const r of part) {
      const sk = Object.entries(r.skipped).map(([k, n]) => `${k}: ${n}`).join('; ') || '-';
      lines.push(`${r.broker} | ${r.crm_total} | ${r.expected} | ${r.in_rozia} | ${r.missing} | ${r.extra} | ${r.broker_differs} | ${sk}`);
      if (listIds && r.missing_ids.length) lines.push(`   chýbajúce id: ${r.missing_ids.join(', ')}`);
    }
    const t = (k) => part.reduce((s, r) => s + r[k], 0);
    lines.push(`SPOLU | ${t('crm_total')} | ${t('expected')} | ${t('in_rozia')} | ${t('missing')} | ${t('extra')} | ${t('broker_differs')} |`);
  }
  return lines.join('\n');
}

/** Hodnotenie: true, ak je všetko, čo sa malo načítať, v Rozii u správneho makléra. */
export const isClean = (rows) => rows.every((r) => r.missing === 0 && r.broker_differs === 0);
