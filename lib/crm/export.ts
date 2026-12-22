/**
 * Export všetkých dát makléra do ZIP s CSV (Excel v SK: bodkočiarka, UTF-8 s BOM).
 * Berie len riadky, ktoré patria prihlásenému maklérovi; oprávnenia navyše vynucuje RLS, lebo dotazy idú v jeho mene.
 */
import { strToU8, zipSync } from 'fflate';

export type Row = Record<string, unknown>;
/** Načíta riadky tabuľky; `by` je stĺpec a `values` hodnoty, na ktoré sa filtruje. */
export type Fetcher = (table: string, by: string, values: string[]) => Promise<Row[]>;

const DELIM = ';';

export function csvCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  let s = Array.isArray(v) ? v.map(String).join(' | ') : typeof v === 'object' ? JSON.stringify(v) : String(v);
  // Ochrana pred vzorcami v Exceli (=, +, -, @ na začiatku); záporné čísla ostanú.
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s) && !/^-?\d+([.,]\d+)?$/.test(s)) s = `'${s}`;
  return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: Row[]): string {
  if (rows.length === 0) return '';
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const lines = [cols.map(csvCell).join(DELIM), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(DELIM))];
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

/** Tabuľky exportu: súbor, názov, popis a stĺpec, podľa ktorého sa viažu na makléra (alebo na jeho klientov/obchody). */
export const EXPORT_TABLES = [
  { file: 'klienti.csv', table: 'clients', label: 'Klienti', by: 'owner_id', via: 'me' },
  { file: 'poznamky-klientov.csv', table: 'client_notes', label: 'Poznámky ku klientom', by: 'client_id', via: 'clients' },
  { file: 'co-klienti-hladaju.csv', table: 'client_wishes', label: 'Čo klienti hľadajú', by: 'client_id', via: 'clients' },
  { file: 'dopyty.csv', table: 'buyer_inquiries', label: 'Dopyty', by: 'broker_id', via: 'me' },
  { file: 'obchody.csv', table: 'mandates', label: 'Nábory a obchody', by: 'broker_id', via: 'me' },
  { file: 'terminy.csv', table: 'mandate_deadlines', label: 'Termíny a lehoty', by: 'mandate_id', via: 'mandates' },
  { file: 'inzeraty.csv', table: 'crm_listings', label: 'Inzeráty', by: 'broker_id', via: 'me' },
  { file: 'ulohy.csv', table: 'crm_tasks', label: 'Úlohy', by: 'owner_id', via: 'me' },
  { file: 'provizie.csv', table: 'commission_ledger', label: 'Pohyby provízií', by: 'broker_id', via: 'me' },
  { file: 'ciele.csv', table: 'broker_goals', label: 'Ciele vo Výkone', by: 'broker_id', via: 'me' },
] as const;

const README = (name: string, date: string, parts: string[]) => `Export dát makléra ${name}, ${date}

Obsah: ${parts.join('; ')}.

Formát: CSV, UTF-8, oddeľovač bodkočiarka (otvorí sa v Exceli aj v Tabuľkách Google).
Sú tu len záznamy, ktoré patria vám. Čo vidíte ako admin kancelárie, ale nepatrí vám, sa nevyváža.
Nie sú tu nahrané súbory (LV, fotky, podpísané zmluvy) ani vygenerované dokumenty; tie si stiahnete v detaile obchodu.
Súbor obsahuje osobné údaje klientov. Uložte ho bezpečne a po použití zmažte.
`;

export const CHUNK = 150;

/** Zostaví ZIP. `me` je id makléra, `fetchRows` načíta riadky (v produkcii cez Supabase v mene makléra). */
export async function buildExport(me: string, name: string, now: Date, fetchRows: Fetcher): Promise<Uint8Array> {
  const ids: Record<string, string[]> = { me: [me] };
  const files: Record<string, Uint8Array> = {};
  const parts: string[] = [];
  for (const t of EXPORT_TABLES) {
    const keys = ids[t.via] ?? [];
    const rows: Row[] = [];
    for (let i = 0; i < keys.length; i += CHUNK) rows.push(...(await fetchRows(t.table, t.by, keys.slice(i, i + CHUNK))));
    if (t.table === 'clients') ids.clients = rows.map((r) => String(r.id));
    if (t.table === 'mandates') ids.mandates = rows.map((r) => String(r.id));
    files[t.file] = strToU8(toCsv(rows.length ? rows : [{ info: 'Žiadne záznamy' }]));
    parts.push(`${t.label} (${rows.length})`);
  }
  files['PRECITAJ.txt'] = strToU8(README(name, now.toISOString().slice(0, 10), parts));
  return zipSync(files, { level: 6 });
}

export const exportFileName = (now: Date) => `rozia-export-${now.toISOString().slice(0, 10)}.zip`;
