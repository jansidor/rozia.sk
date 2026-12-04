// Čisté funkcie na zaradenie súborov knižnice šablón (84 súborov z crm2 / NajBývania) do document_templates. Bez prístupu k databáze a k Storage.
// Pravidlá zaradenia (kódy, rodiny, varianty) sú PREDPOKLAD podľa zoznamu názvov; skutočné názvy súborov môžu byť iné. Dry-run vypíše všetko,
// čo sa nezaradilo podľa pravidla, aby sa tabuľka RULES dala opraviť pred ostrým použitím. Kódy musia sedieť so supabase/seed/document_rules_default.sql.
import { createHash } from 'node:crypto';
import { basename, extname, sep } from 'node:path';

/** Text bez diakritiky, malé písmená, jednoduché medzery. Slúži na porovnávanie názvov. */
export const norm = (s) =>
  String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[_\-.]+/g, ' ').replace(/\s+/g, ' ').trim();

export const slug = (s) => norm(s).replace(/[^a-z0-9 ]/g, '').trim().replace(/ /g, '-').replace(/-+/g, '-').slice(0, 80);

/** Názov bez prípony, verzie (v1.0, 1.3, v2.5) a označenia kópie ((1), kópia, copy). */
export function cleanTitle(filename) {
  const base = basename(filename, extname(filename));
  return base
    .replace(/[_]+/g, ' ')
    .replace(/\(\s*\d+\s*\)\s*$/g, '')
    .replace(/\s*[-–]?\s*(kópia|kopia|copy)(\s*\d+)?\s*$/i, '')
    .replace(/\s*[-–]?\s*\bv?\d+(\.\d+)+\b\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export const versionLabel = (filename) => /\bv?(\d+(?:\.\d+)+)\b/i.exec(basename(filename, extname(filename)))?.[1] ?? null;

const PROPERTY = [
  ['byt', 'byt'], ['dom', 'dom'], ['pozemok', 'pozemok'], ['stavb', 'stavba'], ['komercn', 'komercny-priestor'],
];
const propertyOf = (n) => PROPERTY.find(([k]) => new RegExp(`\\b${k}`).test(n))?.[1] ?? null;

const variantOfContract = (n) => {
  const parts = [];
  if (/mimo priestor/.test(n)) parts.push('mimo priestorov');
  else if (/v priestor/.test(n)) parts.push('v priestoroch');
  if (/neexklu/.test(n)) parts.push('neexkluzívna');
  else if (/exklu/.test(n)) parts.push('exkluzívna');
  return parts.join(', ') || null;
};

/**
 * Pravidlá v poradí: prvé, ktoré sedí na `kategória | názov` (bez diakritiky), rozhodne.
 * Vráti { code, family?, variant?, skip? }. `t` = vyčistený názov, `n` = normalizovaný text, `ext` = prípona.
 */
const RULES = [
  { id: 'logo', test: ({ ext, n }) => ['.png', '.jpg', '.jpeg', '.svg', '.gif'].includes(ext) || /\blogo\b|\blogá\b|\bloga\b/.test(n) && ext !== '.pdf', skip: 'logo alebo obrázok, nie šablóna' },
  { id: 'xlsx', test: ({ ext }) => ['.xls', '.xlsx', '.csv'].includes(ext), skip: 'tabuľka, nie šablóna dokumentu' },
  { id: 'manazerstvo', test: ({ n }) => /manazerstvo|obchodn\w* zastup/.test(n), skip: 'interný dokument (HR), nepatrí do knižnice klientskych dokumentov' },
  {
    id: 'zmluva-predaj',
    test: ({ n }) => /sprostredkovani/.test(n) && /predaj/.test(n),
    make: ({ n }) => { const v = variantOfContract(n); return { family: 'zmluva-o-sprostredkovani-predaja', variant: v, code: `zmluva-o-sprostredkovani-predaja${v ? `-${slug(v)}` : ''}` }; },
  },
  {
    id: 'zmluva-prenajom',
    test: ({ n }) => /sprostredkovani/.test(n) && /najom|najmu|prenajom|prenajm/.test(n),
    make: ({ n, t }) => { const plus = /\bn ?\+|n plus|nplus/.test(n); const v = plus ? 'N+' : variantOfContract(n); return { family: 'zmluva-o-sprostredkovani-prenajmu', variant: v, code: `zmluva-o-sprostredkovani-prenajmu${v ? `-${slug(v)}` : `-${slug(t)}`}` }; },
  },
  { id: 'zmluva-kupa', test: ({ n }) => /sprostredkovani/.test(n) && /\bkup/.test(n), make: () => ({ code: 'zmluva-o-sprostredkovani-kupa-mimo-priestorov' }) },
  { id: 'elektronicka-zmluva', test: ({ n }) => /elektronick\w* (?:\w+ )?zmluv/.test(n), make: ({ n, t }) => ({ code: `elektronicka-zmluva-${/(\d)/.exec(n)?.[1] ?? slug(t)}` }) },
  { id: 'aml', test: ({ n }) => /\baml\b/.test(n), make: () => ({ code: 'aml-dotaznik-makler' }) },
  { id: 'pnz', test: ({ n }) => /\bpnz\b|poziadavka na zmluvu/.test(n), make: () => ({ code: 'pnz-poziadavka-na-zmluvu' }) },
  { id: 'pracovny-list', test: ({ n }) => /pracovny list/.test(n) && propertyOf(n) !== null, make: ({ n }) => ({ code: `pracovny-list-${propertyOf(n)}` }) },
  { id: 'obhliadka', test: ({ n }) => /obhliadk/.test(n), make: () => ({ code: 'zaznam-o-obhliadke' }) },
  { id: 'preberaci-protokol', test: ({ n }) => /preberaci protokol|protokolarne odovzdanie/.test(n), make: () => ({ code: 'preberaci-protokol-predaj' }) },
  { id: 'plnomocenstvo-energie', test: ({ n }) => /plnomocenstvo/.test(n) && /energi/.test(n) && propertyOf(n) !== null, make: ({ n }) => ({ code: `plnomocenstvo-prehlasenie-energii-${propertyOf(n)}` }) },
  { id: 'plnomocenstvo-domu', test: ({ n }) => /plnomocenstvo/.test(n) && /prevod domu/.test(n), make: () => ({ code: 'plnomocenstvo-prevod-domu' }) },
  { id: 'prepis-vody', test: ({ n }) => /vodaren|odber vody|odberu vody/.test(n), make: ({ t }) => ({ family: 'prepis-vody', code: `prepis-vody-${slug(t)}` }) },
  { id: 'prepis-plynu', test: ({ n }) => /\bspp\b|\bplyn/.test(n), make: ({ t }) => ({ family: 'prepis-plynu', code: `prepis-plynu-${slug(t)}` }) },
  { id: 'prepis-elektriny', test: ({ n }) => /\bsse\b|\bssd\b|elektr|zmena odberatela|zmenu odberatela|zmenu uzivatela/.test(n), make: ({ t }) => ({ family: 'prepis-elektriny', code: `prepis-elektriny-${slug(t)}` }) },
  { id: 'trojdohoda', test: ({ n }) => /trojdohoda/.test(n) && propertyOf(n) !== null, make: ({ n }) => ({ family: 'trojdohoda', code: `trojdohoda-${propertyOf(n)}` }) },
  { id: 'express', test: ({ n }) => /express/.test(n) && propertyOf(n) !== null, make: ({ n }) => ({ family: 'express-dohoda', code: `express-dohoda-${propertyOf(n)}` }) },
  { id: 'n-plus-checklist', test: ({ n }) => /n ?plus checklist|n ?\+ checklist/.test(n), make: () => ({ code: 'n-plus-checklist' }) },
  { id: 'informacny-list', test: ({ n }) => /informacny list zaujemca/.test(n), make: () => ({ code: 'informacny-list-zaujemca' }) },
  { id: 'cennik', test: ({ n }) => /cennik doplnkovych|doplnkove sluzby cennik/.test(n), make: () => ({ code: 'cennik-doplnkovych-sluzieb' }) },
];

export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

/** Zaradí jeden súbor. `relPath` je cesta voči priečinku knižnice (prvý priečinok = kategória). */
export function classify(relPath) {
  const parts = relPath.split(sep).flatMap((p) => p.split('/'));
  const filename = parts[parts.length - 1] ?? relPath;
  const category = parts.length > 1 ? parts[0] : 'Ostatné';
  const ext = extname(filename).toLowerCase();
  const title = cleanTitle(filename) || filename;
  const n = norm(`${category} ${title}`);
  const ctx = { n, t: title, ext, category };
  const out = { path: relPath, filename, category, title, ext, version_label: versionLabel(filename), rule: null, code: null, family: null, variant_label: null, action: 'import', reason: null };
  for (const rule of RULES) {
    if (!rule.test(ctx)) continue;
    out.rule = rule.id;
    if (rule.skip) return { ...out, action: 'skip', reason: rule.skip };
    const made = rule.make(ctx);
    return finish({ ...out, code: made.code, family: made.family ?? null, variant_label: made.variant ?? null }, ext);
  }
  return finish({ ...out, code: slug(title) || slug(filename), rule: null }, ext);
}

function finish(o, ext) {
  if (ext === '.docx' || ext === '.pdf') return o;
  if (ext === '.doc') return { ...o, action: 'convert', reason: 'starý .doc: previesť na .docx (LibreOffice) a spustiť znova' };
  return { ...o, action: 'skip', reason: `nepodporovaný formát ${ext || '(bez prípony)'}` };
}

/**
 * Zaradí všetky súbory: odstráni duplikáty podľa kontrolného súčtu, vyrieši kolízie kódov a vráti zoznam + súhrn.
 * @param {{path: string, content: Buffer}[]} files
 */
export function planLibrary(files) {
  const sorted = [...files].sort((a, b) => a.path.localeCompare(b.path, 'sk'));
  const bySum = new Map();
  const usedCodes = new Map();
  const items = [];
  for (const f of sorted) {
    const item = { ...classify(f.path), sha256: sha256(f.content), size: f.content.length };
    if (item.action === 'import') {
      const dupOf = bySum.get(item.sha256);
      if (dupOf) {
        item.action = 'skip'; item.reason = `duplikát súboru ${dupOf}`;
      } else {
        bySum.set(item.sha256, item.path);
        if (usedCodes.has(item.code)) {
          item.collision = item.code;
          item.code = `${item.code}-${item.sha256.slice(0, 6)}`;
        }
        usedCodes.set(item.code, item.path);
      }
    }
    items.push(item);
  }
  const count = (fn) => items.filter(fn).length;
  const summary = {
    files: items.length,
    import: count((i) => i.action === 'import'),
    skip_duplicates: count((i) => i.action === 'skip' && /^duplikát/.test(i.reason)),
    skip_other: count((i) => i.action === 'skip' && !/^duplikát/.test(i.reason)),
    need_conversion: count((i) => i.action === 'convert'),
    unmatched_by_rule: count((i) => i.action === 'import' && !i.rule),
    code_collisions: count((i) => i.collision),
    families: [...new Set(items.filter((i) => i.action === 'import' && i.family).map((i) => i.family))].sort(),
  };
  return { items, summary };
}

const lit = (v) => (v == null ? 'null' : `'${String(v).replace(/'/g, "''")}'`);
export const storagePath = (item) => `templates/${item.code}/v1/${slug(basename(item.filename, extname(item.filename)))}${item.ext}`;

/** SQL na naplnenie document_templates (idempotentné podľa (code, version)). Obsahuje len názvy a kontrolné súčty, žiadne osobné údaje. */
export function buildTemplatesSql(items, { generatedAt = new Date() } = {}) {
  const rows = items.filter((i) => i.action === 'import').map((i) =>
    `(${[lit(i.code), '1', lit(i.title), lit(i.category), lit(i.ext === '.pdf' ? 'pdf' : 'docx'), "'najbyvanie-duplikat'", lit(i.path), lit(storagePath(i)), lit(i.sha256), 'false', lit(i.family), lit(i.variant_label)].join(', ')})`);
  return [
    '-- Naplnenie knižnice šablón (document_templates) z knižnice NajBývania. Súbory sa nahrávajú zvlášť (scripts/seed-templates.mjs --upload alebo ručne do Storage).',
    `-- Vygenerované ${generatedAt.toISOString().slice(0, 10)}, šablón ${rows.length}. Spusti najprv na stagingu. Opakované spustenie nič nezdvojí (unique code + version).`,
    'begin;',
    ...(rows.length === 0 ? [] : [
      'insert into document_templates (code, version, title, category, format, source, source_path, storage_path, checksum_sha256, fillable, family, variant_label) values',
      rows.join(',\n'),
      'on conflict (code, version) do nothing;',
    ]),
    'commit;',
    '',
  ].join('\n');
}
