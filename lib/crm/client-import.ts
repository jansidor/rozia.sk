/**
 * Import klientov z CSV: čítanie súboru a popis výsledku kontroly duplicít.
 * Kontrolu duplicít robí databáza (0050); tu je len rozbor súboru, ktorý beží v prehliadači makléra.
 */
export interface ImportRow { full_name: string; phone: string; email: string; address: string }

export const MAX_IMPORT_ROWS = 500;
export const MAX_IMPORT_BYTES = 1_000_000;

export type ImportStatus = 'new' | 'own' | 'other' | 'file' | 'invalid';

export const STATUS_LABEL: Record<ImportStatus, string> = {
  new: 'Nový klient',
  own: 'Už je v Rozii a máte naň prístup, preskočí sa',
  other: 'Kontakt už v Rozii existuje, preskočí sa',
  file: 'Duplicita v súbore, preskočí sa',
  invalid: 'Chýba meno alebo kontakt, preskočí sa',
};

export const isImportStatus = (s: unknown): s is ImportStatus => typeof s === 'string' && s in STATUS_LABEL;

/** Rozdelí text CSV na bunky. Oddeľovač (čiarka, bodkočiarka, tabulátor) sa určí z hlavičky, úvodzovky a zalomenia v bunke sa zachovajú. */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, '');
  const head = text.split(/\r?\n/, 1)[0] ?? '';
  const delim = [';', '\t', ','].map((d) => [d, head.split(d).length] as const).sort((a, b) => b[1] - a[1])[0]![0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

const ALIASES: Record<keyof ImportRow | 'first' | 'last', string[]> = {
  full_name: ['meno', 'menoapriezvisko', 'celemeno', 'nazov', 'klient', 'name', 'fullname', 'kontakt', 'kontaktnaosoba'],
  first: ['krstnemeno', 'firstname', 'meno1'],
  last: ['priezvisko', 'lastname', 'surname'],
  phone: ['telefon', 'telefonnecislo', 'tel', 'mobil', 'mobilnetelefon', 'telcislo', 'phone', 'cislo'],
  email: ['email', 'emailovaadresa', 'mail', 'emailadresa'],
  address: ['adresa', 'bydlisko', 'trvalebydlisko', 'address', 'ulica', 'mesto'],
};

/** Prvý stĺpec z hlavičky, ktorý zodpovedá niektorému z názvov. */
function findCol(header: string[], names: string[]): number {
  return header.findIndex((h) => names.includes(fold(h)));
}

export type CsvResult = { rows: ImportRow[]; error?: undefined } | { rows?: undefined; error: string };

/** Zo súboru urobí riadky klientov. Prvý riadok musí byť hlavička s aspoň menom (alebo menom a priezviskom) a e-mailom či telefónom. */
export function rowsFromCsv(input: string): CsvResult {
  const table = parseCsv(input);
  if (table.length < 2) return { error: 'Súbor je prázdny. Prvý riadok má byť hlavička (meno, telefón, e-mail) a pod ňou klienti.' };
  const header = table[0]!;
  const cName = findCol(header, ALIASES.full_name);
  const cFirst = findCol(header, ALIASES.first);
  const cLast = findCol(header, ALIASES.last);
  const cPhone = findCol(header, ALIASES.phone);
  const cEmail = findCol(header, ALIASES.email);
  const cAddr = findCol(header, ALIASES.address);
  if (cName < 0 && cLast < 0) return { error: 'V hlavičke chýba stĺpec „Meno“ (alebo „Priezvisko“).' };
  if (cPhone < 0 && cEmail < 0) return { error: 'V hlavičke chýba stĺpec „Telefón“ alebo „E-mail“.' };
  const get = (r: string[], c: number) => (c >= 0 ? (r[c] ?? '').trim() : '');
  // „Meno“ spolu s „Priezvisko“ je krstné meno; samotné „Meno“ je celé meno.
  const first = cFirst >= 0 ? cFirst : cLast >= 0 ? cName : -1;
  const rows = table.slice(1).map((r) => {
    const full_name = cLast >= 0 ? [get(r, first), get(r, cLast)].filter(Boolean).join(' ') : get(r, cName);
    return { full_name, phone: get(r, cPhone), email: get(r, cEmail), address: get(r, cAddr) };
  });
  if (rows.length > MAX_IMPORT_ROWS) return { error: `Naraz sa dá nahrať najviac ${MAX_IMPORT_ROWS} klientov, súbor ich má ${rows.length}. Rozdeľte ho.` };
  return { rows };
}

export const SAMPLE_CSV = 'Meno;Priezvisko;Telefón;E-mail;Adresa\nJana;Nováková;0901 234 567;jana@example.sk;Ružomberok\n';
