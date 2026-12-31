/**
 * Zmluva (dohoda) o sprostredkovaní predaja alebo prenájmu vyplnená z náboru.
 *
 * Vstupom je Word šablóna z knižnice (document_templates, bucket crm-templates), výstupom ten istý dokument,
 * v ktorom sú bodkované medzery nahradené údajmi z náboru. Text zmluvy sa nemení, len sa doplnia známe údaje:
 * záujemca (meno, adresa, telefón, e-mail), opis nehnuteľnosti z LV, cena, provízia v %, doba a miesto podpisu.
 * Čo nevieme, ostane bodkované na ručné doplnenie. Dátum narodenia a spoluvlastníci sa dopĺňajú len z uložených údajov vlastníkov (0033).
 *
 * Funkcie sú čisté (bez siete a databázy), aby sa dali testovať.
 */

import { hasCityDistricts, isTown, locativeSk, signPlaceSk, titleCase } from './sk-locative';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { lvNoFor, lvIsSplit, nameOrderUnsure, type StoredLv } from './lv';

export type ContractPlace = 'mimo-priestorov' | 'v-priestoroch';
export interface ContractVariant { transaction: 'predaj' | 'prenajom'; place: ContractPlace; exclusive: boolean }

/** Kód šablóny v knižnici, napr. zmluva-o-sprostredkovani-predaja-mimo-priestorov-exkluzivna. */
export const contractTemplateCode = (v: ContractVariant) =>
  `zmluva-o-sprostredkovani-${v.transaction === 'prenajom' ? 'prenajmu' : 'predaja'}-${v.place}-${v.exclusive ? 'exkluzivna' : 'neexkluzivna'}`;

/** Druh nehnuteľnosti v článku I šablóny (byt, rodinný dom, pozemok); iné typy nechajú všetky tri varianty. */
export type ContractKind = 'byt' | 'dom' | 'pozemok';
export function contractKind(propertyType: string | null): ContractKind | null {
  if (propertyType === 'byty') return 'byt';
  if (propertyType === 'domy' || propertyType === 'chaty') return 'dom';
  if (propertyType === 'pozemky') return 'pozemok';
  return null;
}

/** Sprostredkovateľ v hlavičke zmluvy. Údaje berie CRM z aktuálneho vystavovateľa (billing_entities), nie z kódu (repo je verejné). */
export interface ContractBroker {
  name: string;
  tradeName: string | null;
  legalForm: 'fo' | 'sro';
  ico: string | null;
  street: string | null;
  zip: string | null;
  city: string | null;
  email: string | null;
  iban: string | null;
  phone: string | null;
  /** Zápis v registri (napr. „zapísaný v živnostenskom registri …“), pripojí sa za meno. */
  registerNote?: string | null;
  /** Platiteľ DPH k dnešnému dňu (0035); null/undefined = nevieme, veta o DPH ostane na ručný výber. */
  vatPayer?: boolean | null;
}

/** Adresa kancelárie (verejná adresa prevádzky, potvrdená 15. 12. 2026); zmluvy o sprostredkovaní ju majú v šablóne, rezervácie sa dopĺňajú. */
export const OFFICE_ADDRESS = 'Podhora 55, 034 01 Ružomberok';

/** Predvolený sprostredkovateľ, kým v Financie → Faktúry nie je zadaný vystavovateľ: Ján Sidor ako fyzická osoba, ostatné údaje ostanú bodkované. */
export const DEFAULT_BROKER: ContractBroker = {
  name: 'Ján Sidor', tradeName: null, legalForm: 'fo', ico: null, street: null, zip: null, city: null, email: null, iban: null, phone: null,
};

export interface ContractData {
  variant: ContractVariant;
  /** Sprostredkovateľ v hlavičke. Ak chýba, tabuľka sprostredkovateľa sa nemení. */
  broker?: ContractBroker;
  kind: ContractKind | null;
  client: { name: string; address: string | null; phone: string | null; email: string | null; birthDate?: string | null; /** Firma alebo SZČO: meno je opis firmy a nemení sa. */ company?: boolean };
  /** Ostatní spoluvlastníci uložení k náboru (mandate_owners); bez nich sa pre nich pridajú prázdne tabuľky. */
  coOwners?: { name: string; address: string | null; birthDate: string | null }[];
  lv: StoredLv | null;
  /** Ulica, číslo, poschodie z pracovného listu (doplnia sa, ak nie sú na LV). */
  ws?: { street: string | null; number: string | null; floor: string | null } | null;
  /** Údaje z karty náboru, ak LV nie je uložený (staršie nábory). */
  mandate: { lvNo: string | null; parcelNo: string | null; areaM2: number | null };
  askingPrice: number | null;
  commissionPct: number | null;
  /** Dátum vo formáte d. m. rrrr (už naformátovaný). */
  validUntil: string | null;
  signPlace: string | null;
  signDate: string | null;
  /** Mestská časť (len Bratislava a Košice); z formulára. */
  cityPart?: string | null;
  /** Údaje prešli formulárom: prázdne miesta na ďalšie parcely sa považujú za „nehodí sa“ a z opisu domu odídu. */
  formDriven?: boolean;
  /** Prenájom: preddavok na služby a energie (EUR mesačne) a provízia pevnou sumou (EUR). */
  servicesEur?: number | null;
  commissionEur?: number | null;
  /** Provízia v EUR slovom (počíta sa mimo tohto súboru, kvôli cyklickému importu). */
  commissionEurWords?: string | null;
}

export interface FillResult { xml: string; filled: string[]; warnings: string[] }

export class TemplateError extends Error {}

// ───────── pomocné ─────────

const BLANK = /\.{3,}|…+/g;
export const decode = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
export const encode = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const T_RE = /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:t(?:\s[^>]*)?\/>/g;
export const norm = (s: string) => s.replace(/[\s ]+/g, ' ').trim();

/** Číslo s medzerami po tisícoch, desatinná čiarka: 125 000 / 3,5. */
export function formatNumber(n: number): string {
  const [i, d] = (Math.round(n * 100) / 100).toFixed(2).split('.') as [string, string];
  const int = i.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return d === '00' ? int : `${int},${d.replace(/0$/, '')}`;
}

const ONES = ['nula', 'jeden', 'dva', 'tri', 'štyri', 'päť', 'šesť', 'sedem', 'osem', 'deväť', 'desať', 'jedenásť', 'dvanásť', 'trinásť', 'štrnásť', 'pätnásť', 'šestnásť', 'sedemnásť', 'osemnásť', 'devätnásť'];
const TENS = ['', '', 'dvadsať', 'tridsať', 'štyridsať', 'päťdesiat', 'šesťdesiat', 'sedemdesiat', 'osemdesiat', 'deväťdesiat'];
const HUNDREDS = ['', 'sto', 'dvesto', 'tristo', 'štyristo', 'päťsto', 'šesťsto', 'sedemsto', 'osemsto', 'deväťsto'];

function words999(n: number): string {
  if (n < 20) return ONES[n]!;
  const h = Math.floor(n / 100), rest = n % 100;
  const tail = rest === 0 ? '' : rest < 20 ? ONES[rest]! : TENS[Math.floor(rest / 10)]! + (rest % 10 ? ONES[rest % 10]! : '');
  return HUNDREDS[h]! + tail;
}

/** Slovom pre percentá provízie (0 až 999,99): 3 → „tri“, 3,5 → „tri celé päť“, 2,25 → „dva celé dvadsaťpäť“. */
export function numberToWordsSk(n: number): string {
  if (!Number.isFinite(n) || n < 0 || n >= 1000) throw new RangeError('Mimo rozsahu');
  const [i, d] = (Math.round(n * 100) / 100).toFixed(2).split('.') as [string, string];
  const dec = d.replace(/0+$/, '');
  const base = words999(Number(i));
  // Desatinná časť s nulou na začiatku (2,05) sa číta „nula päť“, inak by sa zamenila za 2,5.
  return dec ? `${base} celé ${dec.startsWith('0') ? 'nula ' : ''}${words999(Number(dec))}` : base;
}

/**
 * Percentá slovom aj so správnym tvarom slova „percento“: 1 → jedno percento, 3 → tri percentá, 5 → päť percent,
 * 3,5 → tri celé päť percenta, 2,5 → dve celé päť percenta.
 */
export function percentWordsSk(n: number): { words: string; unit: string } {
  const w = numberToWordsSk(n);
  const int = Math.trunc(n);
  if (!Number.isInteger(Math.round(n * 100) / 100)) {
    const fixed = w.replace(/^jeden celé/, 'jedna celá').replace(/^dva celé/, 'dve celé');
    return { words: fixed, unit: 'percenta' };
  }
  if (int === 1) return { words: 'jedno', unit: 'percento' };
  if (int >= 2 && int <= 4) return { words: w.replace(/^dva$/, 'dve'), unit: 'percentá' };
  return { words: w, unit: 'percent' };
}

export { titleCase } from './sk-locative';
/** Okresný úrad, katastrálny odbor sídli v okresnom meste: Bratislava II → Bratislava. */
export const officeOf = (district: string | null) => (district ? district.replace(/\s+[IVX]+$/, '').trim() || null : null);
export const floorOf = (f: string | null) => (f && /^\d+$/.test(f.trim()) ? (Number(f) === 0 ? 'prízemie' : `${Number(f)}.`) : f);
/** „Na LV sú 2 vlastníci“ / „je 5 vlastníkov“. */
export const countSk = (n: number, one: string, few: string, many: string) => (n === 1 ? `je 1 ${one}` : n >= 2 && n <= 4 ? `sú ${n} ${few}` : `je ${n} ${many}`);
/** Zoznam „a, b a c“. */
/** Počet izieb s tvarom podstatného mena: 1 izba, 3 izby, 5 izieb. */
export const roomsSk = (n: number | string): string => { const k = Number(n); return k === 1 ? '1 izba' : k >= 2 && k <= 4 ? `${k} izby` : `${k} izieb`; };

export const listSk = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} a ${xs[xs.length - 1]}`);

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

/** 2027-05-31 → „31. 5. 2027“; neplatný alebo prázdny vstup → null. */
/** ISO dátum narodenia (rrrr-mm-dd) → „d. m. rrrr“. Bez obmedzenia rokov. */
export function skBirthDate(v: string | null | undefined): string | null {
  const m = (v ?? '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${Number(m[3])}. ${Number(m[2])}. ${m[1]}` : null;
}

export function skDate(v: string | null): string | null {
  const m = (v ?? '').match(ISO);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d || y < 2000 || y > 2100) return null;
  return `${d}. ${mo}. ${y}`;
}

// ───────── odseky ─────────

interface Para { xml: string; text: string }

/**
 * Nahradí bodkované medzery v odseku hodnotami v poradí; null alebo chýbajúca hodnota medzeru nechá. Zachová formát behov.
 * Medzery okolo doplnenej hodnoty sa upravia: „31. 5. 2027 .“ → „31. 5. 2027.“, „Hlavná 1 ,“ → „Hlavná 1,“, „Hrabušicea to“ → „Hrabušice, a to“.
 */
export function fillParagraphXml(pXml: string, values: (string | null | undefined)[], pattern: RegExp = BLANK): { xml: string; count: number } {
  const full = paraText(pXml);
  const reps: { s: number; e: number; v: string }[] = [];
  let k = 0;
  for (const m of full.matchAll(pattern)) {
    const v = values[k++];
    if (v == null || v.trim() === '') continue;
    let s = m.index!, e = m.index! + m[0].length, val = v.trim();
    const after = full.slice(e);
    const ws = after.match(/^[ \u00a0]+(?=[.,;:)])/);
    if (ws) e += ws[0].length;
    else if (/^a to\b/.test(after)) val += ', ';
    else if (/^[\p{L}\d(„]/u.test(after)) val += ' ';
    const before = full.slice(0, s);
    const dbl = before.match(/([ \u00a0]{2,})$/);
    if (dbl) s -= dbl[1]!.length - 1;
    else if (/[\p{L}\d]$/u.test(before) && !/^[,.]/.test(val)) val = ' ' + val;
    reps.push({ s, e, v: val });
  }
  if (reps.length === 0) return { xml: pXml, count: 0 };
  return { xml: spliceParagraph(pXml, reps), count: reps.length };
}

/** Nahradí v texte odseku každý výskyt vzoru (aj cez viac behov) výsledkom funkcie; null nechá, '' zmaže. */
export function replaceInParagraph(pXml: string, pattern: RegExp, fn: (m: RegExpMatchArray) => string | null): { xml: string; count: number } {
  const full = paraText(pXml);
  const reps: { s: number; e: number; v: string }[] = [];
  for (const m of full.matchAll(pattern.global ? pattern : new RegExp(pattern.source, pattern.flags + 'g'))) {
    const v = fn(m);
    if (v != null) reps.push({ s: m.index!, e: m.index! + m[0].length, v });
  }
  if (reps.length === 0) return { xml: pXml, count: 0 };
  return { xml: spliceParagraph(pXml, reps), count: reps.length };
}

/** Prepíše úseky textu odseku (pozície v spojenom texte behov) a zachová formát behov. */
function spliceParagraph(pXml: string, reps: { s: number; e: number; v: string }[]): string {
  const runs: { start: number; end: number; text: string; selfClosing: boolean }[] = [];
  for (const m of pXml.matchAll(T_RE)) runs.push({ start: m.index!, end: m.index! + m[0].length, text: m[1] === undefined ? '' : decode(m[1]), selfClosing: m[1] === undefined });
  const texts = runs.map((r) => r.text);
  const offs: number[] = [];
  let acc = 0;
  for (const t of texts) { offs.push(acc); acc += t.length; }
  // Beh, v ktorom leží znak na pozícii pos (posledný beh so začiatkom <= pos; prázdne behy majú rovnaký začiatok ako ďalší).
  const at = (pos: number) => { let i = offs.length - 1; while (i > 0 && offs[i]! > pos) i--; return i; };
  for (const r of [...reps].sort((a, b) => b.s - a.s)) {
    if (r.e <= r.s && r.v === '') continue;
    const i = at(r.s), j = r.e > r.s ? at(r.e - 1) : i;
    const a = r.s - offs[i]!, b = r.e - offs[j]!;
    if (i === j) texts[i] = texts[i]!.slice(0, a) + r.v + texts[i]!.slice(b);
    else {
      texts[i] = texts[i]!.slice(0, a) + r.v;
      for (let x = i + 1; x < j; x++) texts[x] = '';
      texts[j] = texts[j]!.slice(b);
    }
  }
  let out = '';
  let last = 0;
  runs.forEach((r, idx) => {
    out += pXml.slice(last, r.start);
    out += r.selfClosing && texts[idx] === '' ? pXml.slice(r.start, r.end) : `<w:t xml:space="preserve">${encode(texts[idx]!)}</w:t>`;
    last = r.end;
  });
  out += pXml.slice(last);
  return out;
}

export const paraText = (pXml: string) => [...pXml.matchAll(T_RE)].map((m) => (m[1] === undefined ? '' : decode(m[1]))).join('');

/** Úprava textu: vzor → náhrada ('' zmaže). Použije sa na každý odsek dokumentu. */
export type TextFix = [RegExp, string | ((m: RegExpMatchArray) => string | null)];

/** Prejde všetky odseky a použije opravy textu (cez hranice behov, formát ostane). Vráti počet zmien. */
export function polishParagraphs(xml: string, fixes: TextFix[]): { xml: string; count: number } {
  let count = 0;
  const out = xml.replace(/<w:p[ >][\s\S]*?<\/w:p>/g, (p) => {
    let cur = p;
    for (const [re, rep] of fixes) {
      const r = replaceInParagraph(cur, re, typeof rep === 'string' ? () => rep : rep);
      if (r.count) { cur = r.xml; count += r.count; }
    }
    return cur;
  });
  return { xml: out, count };
}

/**
 * Opravy, ktoré platia pre všetky zmluvy a dohody z knižnice: gramatické chyby šablón a nehodiace sa časti podľa obce z LV.
 * municipality = obec z LV (null = LV nemáme, vtedy sa nič podľa obce nemení).
 */
export function commonFixes(municipality: string | null): TextFix[] {
  const fixes: TextFix[] = [
    // „zapísané na LV č. 12 vedený Okresným úradom“: LV (list vlastníctva) je v 6. páde → „vedenom“.
    [/(LV č\.[^,]{0,80}?,?\s+)vedený(\s+Okresným úradom)/, (m) => `${m[1]}vedenom${m[2]}`],
    [/prízemí poschodí/, 'prízemí'],
    // Doplnená mestská časť: „v mestskej časti Ružinov v okrese …“ → čiarka pred „v okrese“ (v šablóne je za bodkami bez nej).
    [/(v[ \u00a0]mestskej časti[ \u00a0]+[^\s.,…][^.,…]*?)([ \u00a0]+v[ \u00a0]okrese)/, (m) => `${m[1]},${m[2]}`],
  ];
  if (municipality) {
    const town = isTown(municipality);
    // „v (obci/meste)“ / „obci/meste“ → podľa štatútu obce.
    fixes.push([/\(obci\/meste\)|obci\/meste/, town ? 'meste' : 'obci']);
    if (!hasCityDistricts(municipality)) {
      // Mestské časti má len Bratislava a Košice: „, v mestskej časti ……,“ a „ - m.č. ……“ preč.
      fixes.push([/,?[ \u00a0]*v[ \u00a0]mestskej časti[ \u00a0]*[.…]{3,}[ \u00a0]*,?[ \u00a0]*/, ', ']);
      fixes.push([/[ \u00a0]*-[ \u00a0]*m\.[ \u00a0]?č\.[ \u00a0]*[.…]{3,}(?:[ \u00a0]+(?=:))?/, '']);
    }
  }
  return fixes;
}

// ───────── tabuľka záujemcu ─────────

const CLIENT_LABELS: Record<string, keyof ContractData['client'] | 'birth'> = {
  'meno a priezvisko:': 'name',
  'trvale bytom:': 'address',
  'dátum nar.:': 'birth',
  'tel.:': 'phone',
  'e-mail:': 'email',
};

/** Do bunky dá text (prvý odsek bunky, formát podľa bunky s popisom). Bunka musí byť prázdna alebo bodkovaná. */
export function fillCell(cellXml: string, value: string, rPr: string): string {
  const pm = cellXml.match(/<w:p[ >][\s\S]*?<\/w:p>|<w:p\/>/);
  if (!pm) return cellXml;
  const p = pm[0];
  const run = `<w:r>${rPr}<w:t xml:space="preserve">${encode(value)}</w:t></w:r>`;
  let np: string;
  if (p === '<w:p/>') np = `<w:p>${run}</w:p>`;
  else if (/<w:t[\s>]/.test(p)) {
    const r = fillParagraphXml(p, [value]);
    // Bunka s prázdnymi znakmi („         “) nemá bodky, takže sa nič nenahradilo: hodnotu zapíšeme do odseku namiesto prázdnych znakov.
    if (r.count === 0 && norm(paraText(p)) === '') {
      const open = p.match(/^<w:p[^>]*>/)![0];
      const pPr = p.match(/<w:pPr>[\s\S]*?<\/w:pPr>/)?.[0] ?? '';
      np = `${open}${pPr}${run}</w:p>`;
    } else np = r.xml;
  } else np = p.replace(/<\/w:p>$/, `${run}</w:p>`);
  return cellXml.replace(p, np);
}

/** Prepíše text prvého odseku bunky (zachová vlastnosti odseku aj písma), aj keď tam už nejaký text je. */
export function replaceCellText(cellXml: string, value: string, rPr: string): string {
  const pm = cellXml.match(/<w:p[ >][\s\S]*?<\/w:p>/);
  if (!pm) return fillCell(cellXml, value, rPr);
  const pPr = pm[0].match(/<w:pPr>[\s\S]*?<\/w:pPr>/)?.[0] ?? '';
  const open = pm[0].match(/^<w:p[^>]*>/)![0];
  return cellXml.replace(pm[0], `${open}${pPr}<w:r>${rPr}<w:t xml:space="preserve">${encode(value)}</w:t></w:r></w:p>`);
}

/** „Mária Vzorová r. Nováková“ → „Mária Vzorová, rod. Nováková“; rodné priezvisko rovnaké ako priezvisko sa vynechá. */
export function contractPersonName(raw: string): string {
  const m = raw.match(/^(.*?)\s+r\.\s+(\S.*)$/);
  if (!m) return raw;
  const name = m[1]!.trim();
  const birth = m[2]!.trim();
  return birth.toLowerCase() === name.split(/\s+/).pop()!.toLowerCase() || birth.toLowerCase() === name.split(/\s+/)[0]!.toLowerCase() ? name : `${name}, rod. ${birth}`;
}

function fillClientTables(xml: string, c: ContractData['client'], filled: string[]): string {
  let seen = 0;
  return xml.replace(/<w:tbl>[\s\S]*?<\/w:tbl>/g, (tbl) => {
    const found = [...tbl.matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)];
    const cells = found.map((m) => m[0]);
    const labels = cells.map((cx) => norm(paraText(cx)).toLowerCase());
    if (!labels.includes('meno a priezvisko:')) return tbl;
    seen++;
    if (seen > 1) throw new TemplateError('Šablóna obsahuje viac záujemcov. Použite čistú šablónu.');
    // Bunky sa menia podľa poradia (nie podľa textu): prázdne bunky môžu mať rovnaké XML.
    const next = [...cells];
    labels.forEach((label, i) => {
      const key = CLIENT_LABELS[label];
      const valueCell = cells[i + 1];
      if (!key || valueCell === undefined) return;
      const existing = norm(paraText(valueCell)).replace(BLANK, '').trim();
      if (existing) throw new TemplateError('Šablóna už obsahuje údaje iného záujemcu. Použite čistú šablónu.');
      const value = key === 'birth' ? c.birthDate ?? null : key === 'name' ? (c.company ? c.name : contractPersonName(c.name)) : (c[key] as string | null | undefined);
      if (!value) return;
      const rPr = cells[i]!.match(/<w:rPr>[\s\S]*?<\/w:rPr>/)?.[0] ?? '';
      next[i + 1] = fillCell(valueCell, value, rPr);
      filled.push(key === 'name' ? 'meno záujemcu' : key === 'address' ? 'adresa' : key === 'birth' ? 'dátum narodenia' : key === 'phone' ? 'telefón' : 'e-mail');
    });
    let out = '';
    let last = 0;
    found.forEach((m, i) => { out += tbl.slice(last, m.index!) + next[i]!; last = m.index! + m[0].length; });
    return out + tbl.slice(last);
  });
}

// ───────── tabuľka sprostredkovateľa ─────────

const BROKER_LABELS: Record<string, string> = {
  'názov spoločnosti:': 'name',
  'sídlo/miesto podnikania:': 'seat',
  'adresa kancelárie:': 'office',
  'ičo:': 'ico',
  'tel.:': 'phone',
  'e-mail:': 'email',
  'iban:': 'iban',
  'spoločnosť zastupuje:': 'rep',
};
const DOTS = '......................................';
const BROKER_FIELD_NAME: Record<string, string> = { name: 'meno', seat: 'sídlo', office: 'adresa kancelárie', ico: 'IČO', phone: 'telefón', email: 'e-mail', iban: 'IBAN' };

/** 57147507 → „57 147 507“. */
export const formatIco = (v: string) => (/^\d{8}$/.test(v) ? `${v.slice(0, 2)} ${v.slice(2, 5)} ${v.slice(5)}` : v);
/** SK1234567890123456789012 → po štvoriciach. */
export const formatIban = (v: string) => v.replace(/\s+/g, '').replace(/(.{4})/g, '$1 ').trim();

export function brokerValues(b: ContractBroker): Record<string, string | null> {
  const nm = [b.name, b.tradeName && b.tradeName !== b.name ? b.tradeName : null, b.registerNote?.trim() || null].filter(Boolean).join(', ');
  const seat = [b.street, [b.zip, b.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  return {
    name: nm || null,
    seat: seat || null,
    // Kancelária, kde sa zmluvy podpisujú (platí pre všetkých maklérov).
    office: OFFICE_ADDRESS,
    ico: b.ico ? formatIco(b.ico) : null,
    phone: b.phone,
    email: b.email,
    iban: b.iban ? formatIban(b.iban) : null,
    // Fyzická osoba koná sama; riadok „spoločnosť zastupuje“ sa jej netýka.
    rep: b.legalForm === 'fo' ? '–' : null,
  };
}

/** Vyplní tabuľku sprostredkovateľa (tá, ktorá má riadok „názov spoločnosti:“). Neprázdne bunky nechá, čo nevieme, doplní bodkami. */
function fillBrokerTable(xml: string, b: ContractBroker, filled: string[], missing: string[]): string {
  const vals = brokerValues(b);
  return xml.replace(/<w:tbl>[\s\S]*?<\/w:tbl>/g, (tbl) => {
    const found = [...tbl.matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)];
    const cells = found.map((m) => m[0]);
    const labels = cells.map((cx) => norm(paraText(cx)).toLowerCase());
    if (!labels.includes('názov spoločnosti:')) return tbl;
    const next = [...cells];
    labels.forEach((label, i) => {
      const key = BROKER_LABELS[label];
      const valueCell = cells[i + 1];
      if (!key || valueCell === undefined) return;
      const existing = norm(paraText(valueCell)).replace(BLANK, '').trim();
      const v = vals[key] ?? null;
      const rPr = cells[i]!.match(/<w:rPr>[\s\S]*?<\/w:rPr>/)?.[0] ?? '';
      if (existing) {
        // Šablóna môže mať sprostredkovateľa predvyplneného (napr. staré s.r.o.). Platí vystavovateľ z CRM,
        // inak by zmluva niesla cudzie IČO, IBAN a kontakt. Čo vystavovateľ nemá, ostane bodkami.
        if (key === 'rep' && v == null) return;
        const oldRPr = valueCell.match(/<w:rPr>[\s\S]*?<\/w:rPr>/)?.[0] ?? rPr;
        next[i + 1] = replaceCellText(valueCell, v ?? DOTS, oldRPr);
        if (v) filled.push(`sprostredkovateľ: ${BROKER_FIELD_NAME[key] ?? 'údaj'} (prepísané zo šablóny)`);
        else if (key !== 'rep') missing.push(BROKER_FIELD_NAME[key] ?? key);
        return;
      }
      next[i + 1] = fillCell(valueCell, v ?? DOTS, rPr);
      if (v) filled.push(`sprostredkovateľ: ${BROKER_FIELD_NAME[key] ?? 'údaj'}`);
      else if (key !== 'rep') missing.push(BROKER_FIELD_NAME[key] ?? key);
    });
    let out = '';
    let last = 0;
    found.forEach((m, i) => { out += tbl.slice(last, m.index!) + next[i]!; last = m.index! + m[0].length; });
    return out + tbl.slice(last);
  });
}

// ───────── viac vlastníkov ─────────

const stripIds = (x: string) => x.replace(/ w14:(paraId|textId)="[^"]*"/g, '');
const plainPara = (text: string) => `<w:p><w:r><w:t xml:space="preserve">${encode(text)}</w:t></w:r></w:p>`;
const tablesOf = (xml: string) => [...xml.matchAll(/<w:tbl>[\s\S]*?<\/w:tbl>/g)];
const tableText = (t: string) => norm(decode(t.replace(/<\/w:(p|tc)>/g, ' ').replace(/<[^>]+>/g, ''))).toLowerCase();

/**
 * Pri viacerých vlastníkoch (LV) pridá za tabuľku záujemcu prázdne kópie pre ďalších spoluvlastníkov a do podpisovej tabuľky
 * riadok podpisu pre každého z nich. Mená ostatných vlastníkov sa neukladajú, preto ostávajú bodkované na ručné doplnenie.
 */
export function addCoOwners(filledXml: string, blankXml: string, owners: number, co: NonNullable<ContractData['coOwners']> = []): string {
  const extra = Math.min(Math.max(owners - 1, 0), 10);
  if (extra === 0) return filledXml;
  const blank = tablesOf(blankXml).find((m) => tableText(m[0]).includes('meno a priezvisko:'))?.[0];
  let out = filledXml;
  if (blank) {
    const filled = tablesOf(out).find((m) => tableText(m[0]).includes('meno a priezvisko:'));
    if (filled) {
      let ins = '';
      for (let k = 2; k <= extra + 1; k++) {
        const o = co[k - 2];
        ins += plainPara(o ? `Ďalší spoluvlastník č. ${k}:` : `Ďalší spoluvlastník č. ${k} (údaje doplňte ručne):`)
          + (o ? fillClientTables(stripIds(blank), { name: o.name, address: o.address, phone: null, email: null, birthDate: skBirthDate(o.birthDate) }, []) : stripIds(blank));
      }
      const at = filled.index! + filled[0].length;
      out = out.slice(0, at) + ins + out.slice(at);
    }
  }
  const sign = tablesOf(out).reverse().find((m) => {
    const t = tableText(m[0]);
    return t.includes('záujemca') && t.includes('sprostredkovateľ') && (m[0].match(/<w:tr[ >]/g) ?? []).length === 2 && t.length < 200;
  });
  if (sign) {
    const rows = [...sign[0].matchAll(/<w:tr[ >][\s\S]*?<\/w:tr>/g)].map((m) => m[0]);
    const cellsOf = (r: string) => [...r.matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)].map((m) => m[0]);
    const [line, label] = rows;
    const lc = cellsOf(line!), bc = cellsOf(label!);
    if (lc.length === 3 && bc.length === 3) {
      const blankCell = (c: string) => c.replace(/<w:p[ >][\s\S]*?<\/w:p>|<w:p\/>/g, '<w:p/>').replace(/(<w:p\/>)+/, '<w:p/>');
      const setText = (c: string, text: string) => {
        const rPr = c.match(/<w:rPr>[\s\S]*?<\/w:rPr>/)?.[0] ?? '';
        return replaceCellText(c, text, rPr);
      };
      let add = '';
      for (let k = 2; k <= extra + 1; k++) {
        const r1 = line!.replace(lc[0]!, blankCell(lc[0]!)).replace(lc[2]!, lc[2]!);
        const r2 = label!.replace(bc[0]!, blankCell(bc[0]!)).replace(bc[2]!, setText(bc[2]!, co[k - 2] ? `Záujemca (${contractPersonName(co[k - 2]!.name)})` : `Záujemca (spoluvlastník č. ${k})`));
        add += stripIds(r1) + stripIds(r2);
      }
      const end = sign.index! + sign[0].length - '</w:tbl>'.length;
      out = out.slice(0, end) + add + out.slice(end);
    }
  }
  return out;
}

// ───────── článok I ─────────

/** „na … poschodí“: číslo s bodkou, prízemie → „prízemí“ (slovo „poschodí“ za ním odstráni oprava textu). */
const floorInSentence = (f: string | null) => { const v = floorOf(f); return v === 'prízemie' ? 'prízemí' : v; };

function bytValues(d: ContractData, warnings: string[]): (string | null)[] {
  const lv = d.lv;
  const unit = lv?.units[0];
  const bld = lv?.buildings[0];
  if (lv && lv.units.length > 1) warnings.push('Na LV je viac bytov. Číslo bytu skontrolujte.');
  const [shareA, shareB] = (unit?.commonShare ?? '').split('/').map((x) => x.trim() || null);
  return [
    unit?.number ?? null, floorInSentence(unit?.floor ?? null) ?? floorInSentence(d.ws?.floor ?? null), bld?.supisne ?? null,
    [d.ws?.street, d.ws?.number].filter(Boolean).join(' ') || null, unit?.entrance ?? null,
    titleCase(lv?.municipality ?? null), d.cityPart ?? null, lv?.district ?? null, lv?.cadastralArea ?? null,
    bld?.parcel ?? d.mandate.parcelNo, shareA ?? null, shareB ?? null, lvNoFor(lv, 'byt') ?? d.mandate.lvNo, officeOf(lv?.district ?? null),
  ];
}

function domValues(d: ContractData, warnings: string[]): (string | null)[] {
  const lv = d.lv;
  const bld = lv?.buildings[0];
  const under = bld?.parcel ?? d.mandate.parcelNo;
  const others = (lv?.parcels ?? []).filter((p) => p.number !== under);
  if (others.length > 2) warnings.push(`Na LV ${countSk(others.length + 1, 'parcela', 'parcely', 'parciel')}, zmluva má miesto na tri. Ostatné doplňte ručne.`);
  const area = (n: number | null | undefined) => (n == null ? null : formatNumber(n));
  const locative = locativeSk(titleCase(lv?.municipality ?? null));
  if (locative) warnings.push(`Obec v 6. páde („v ${locative}“) je automatický návrh, skontrolujte tvar.`);
  return [
    bld?.supisne ?? null, d.ws?.street ?? null, d.ws?.number ?? null, locative, under,
    others[0]?.number ?? null, area(others[0]?.areaM2), others[1]?.number ?? null, area(others[1]?.areaM2),
    lv?.cadastralArea ?? null, titleCase(lv?.municipality ?? null), d.cityPart ?? null, lv?.district ?? null, lvNoFor(lv, 'dom') ?? d.mandate.lvNo, officeOf(lv?.district ?? null),
  ];
}

function pozemokValues(d: ContractData): (string | null)[] {
  const lv = d.lv;
  const ps = lv?.parcels ?? [];
  const nums = ps.length ? listSk(ps.map((p) => p.number)) : d.mandate.parcelNo;
  // Pri viacerých parcelách sa výmery píšu s jednotkou pri každej („3 500 m2, 800 m2 a 120,5“ + „m2“ zo šablóny), inak by čiarka v 120,5 splývala so zoznamom.
  const areas = ps.length && ps.every((p) => p.areaM2 != null)
    ? (ps.length === 1 ? formatNumber(ps[0]!.areaM2!) : listSk(ps.map((p, i) => (i === ps.length - 1 ? formatNumber(p.areaM2!) : `${formatNumber(p.areaM2!)} m2`))))
    : (!ps.length && d.mandate.areaM2 != null ? formatNumber(d.mandate.areaM2) : null);
  const kindsAll = ps.map((p) => p.kind.toLowerCase());
  const kinds = ps.length && ps.every((p) => p.kind)
    ? (new Set(kindsAll).size === 1 ? kindsAll[0]! : kindsAll.some((k) => / a /.test(k)) ? kindsAll.join(', ') : listSk(kindsAll))
    : null;
  return [
    nums, areas, kinds, lv?.cadastralArea ?? null, titleCase(lv?.municipality ?? null), d.cityPart ?? null, lv?.district ?? null,
    lvNoFor(lv, 'pozemok') ?? d.mandate.lvNo, officeOf(lv?.district ?? null),
  ];
}

/** Viac parciel: „pozemku s parcelným číslom … ktorý sa nachádza“ → množné číslo (gramatická zhoda, význam sa nemení). */
const POZEMOK_PLURAL: TextFix[] = [
  [/^pozemku s parcelným číslom/, 'pozemkov s parcelnými číslami'],
  [/, druh pozemku /, ', druhy pozemkov '],
  [/ktorý sa nachádza/, 'ktoré sa nachádzajú'],
];

const VARIANT_START: Record<ContractKind, RegExp> = {
  byt: /^bytu č\./,
  dom: /^rodinného domu/,
  pozemok: /^pozemku s parcelným/,
};

// ───────── celý dokument ─────────

/** Vyplní word/document.xml šablóny. Vyhodí TemplateError, ak šablóna nie je čistá (obsahuje cudzieho záujemcu). */
export function fillContractXml(xml: string, d: ContractData): FillResult {
  const filled: string[] = [];
  const warnings: string[] = [];
  let out = fillClientTables(xml, d.client, filled);
  const owners = Math.max(d.lv?.ownerCount ?? 0, d.coOwners ? d.coOwners.length + 1 : 0);
  if (owners > 1) {
    const known = d.coOwners?.length ?? 0;
    out = addCoOwners(out, xml, owners, d.coOwners ?? []);
    warnings.push(known >= owners - 1
      ? `Na LV ${countSk(owners, 'vlastník', 'vlastníci', 'vlastníkov')}. Zmluvu musia podpísať všetci. Údaje spoluvlastníkov sú z LV, skontrolujte ich.`
      : `Na LV ${countSk(owners, 'vlastník', 'vlastníci', 'vlastníkov')}. Do zmluvy sme pridali tabuľky a riadky podpisu pre ďalších spoluvlastníkov${known ? ' (časť údajov chýba)' : ', ich údaje doplňte ručne'} a zmluvu musia podpísať všetci. Údaje z LV si uložíte v kroku Zmluva: „Doplniť vlastníkov z LV“.`);
  }
  if (d.broker) {
    const missing: string[] = [];
    out = fillBrokerTable(out, d.broker, filled, missing);
    if (missing.length) warnings.push(`V hlavičke chýbajú údaje sprostredkovateľa: ${missing.join(', ')}. Doplňte ich v Financie → Faktúry (vystavovateľ) alebo ručne.`);
  }

  for (const c of d.coOwners ?? []) if (nameOrderUnsure(c.name)) { const n = c.name; warnings.push(`Meno spoluvlastníka „${n}“ má viac než dve slová, poradie priezviska a mena z LV nie je isté, ostalo ako na LV. Skontrolujte ho.`); }
  const muni = titleCase(d.lv?.municipality ?? null);
  const signPlace = signPlaceSk(d.signPlace, [muni, d.broker?.city]);
  if (d.signPlace && !signPlace) warnings.push(`Miesto podpisu „${d.signPlace}“ sme nevedeli dať do 6. pádu („V … dňa“). Doplňte ho ručne.`);
  const paras: Para[] = [...out.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)].map((m) => ({ xml: m[0], text: norm(paraText(m[0])) }));
  const variantIdx = (k: ContractKind) => paras.findIndex((p) => VARIANT_START[k].test(p.text));
  const idx = { byt: variantIdx('byt'), dom: variantIdx('dom'), pozemok: variantIdx('pozemok') };
  const replace = new Map<number, string>();
  const fill = (i: number, values: (string | null)[], label: string) => {
    if (i < 0) return;
    const r = fillParagraphXml(paras[i]!.xml, values);
    if (r.count) { replace.set(i, r.xml); filled.push(label); }
  };

  if (d.kind && idx[d.kind] >= 0) {
    if (d.kind === 'byt') fill(idx.byt, bytValues(d, warnings), 'opis bytu');
    if (d.kind === 'dom') {
      fill(idx.dom, domValues(d, warnings), 'opis domu');
      if ((d.lv || d.formDriven) && replace.has(idx.dom)) {
        // Nevyužité miesta na ďalšie parcely („a pozemku s parc. č. …… o výmere …… m2“) sa pri uloženom LV vynechajú.
        let x = replace.get(idx.dom)!;
        x = replaceInParagraph(x, /[ \u00a0]+a[ \u00a0]pozemku s[ \u00a0]parc\. č\.[ \u00a0]*[.…]{3,}[ \u00a0]*o výmere[ \u00a0]*[.…]{3,}[ \u00a0]*m2/, () => '').xml;
        x = replaceInParagraph(x, /[ \u00a0]+a[ \u00a0]zároveň pozemku s[ \u00a0]parc\. č\.[ \u00a0]*[.…]{3,}[ \u00a0]*o výmere[ \u00a0]*[.…]{3,}[ \u00a0]*m2/, () => '').xml;
        replace.set(idx.dom, x);
      }
    }
    if (d.kind === 'pozemok') {
      fill(idx.pozemok, pozemokValues(d), 'opis pozemku');
      const ps = d.lv?.parcels ?? [];
      if (ps.length > 1 && replace.has(idx.pozemok)) {
        const fixes = new Set(ps.map((p) => p.kind.toLowerCase())).size > 1 ? POZEMOK_PLURAL : POZEMOK_PLURAL.filter((f) => !/druh/.test(f[0].source));
        let x = replace.get(idx.pozemok)!;
        for (const [re, rep] of fixes) x = replaceInParagraph(x, re, () => rep as string).xml;
        replace.set(idx.pozemok, x);
      }
    }
    // Ostatné dva varianty a oddeľovače „alebo“ medzi nimi preč.
    const all = [idx.byt, idx.dom, idx.pozemok].filter((i) => i >= 0);
    const from = Math.min(...all), to = Math.max(...all);
    for (let i = from; i <= to; i++) {
      if (i === idx[d.kind]) continue;
      const empty = paras[i]!.text === '' && !/<w:sectPr|<w:drawing|<w:pict/.test(paras[i]!.xml);
      if (all.includes(i) || paras[i]!.text === 'alebo' || empty) replace.set(i, '');
    }
  } else if (!d.kind) {
    warnings.push('Typ nehnuteľnosti nie je byt, dom ani pozemok. Opis v článku I doplňte ručne a nehodiace sa varianty vymažte.');
  }

  paras.forEach((p, i) => {
    if (/^Strany sa dohodli, že Sprostredkovateľ bude Nehnuteľnosť ponúkať/.test(p.text)) {
      fill(i, d.variant.transaction === 'prenajom'
        ? [d.askingPrice != null ? formatNumber(d.askingPrice) : null, d.servicesEur != null ? formatNumber(d.servicesEur) : null]
        : [d.askingPrice != null ? formatNumber(d.askingPrice) : null], d.variant.transaction === 'prenajom' ? 'nájomné' : 'cena');
    } else if (/^Strany sa dohodli, že výška sprostredkovateľskej provízie/.test(p.text)) {
      if (d.variant.transaction === 'predaj' && d.commissionPct != null && d.commissionPct > 0 && d.commissionPct < 100) {
        const pw = percentWordsSk(d.commissionPct);
        fill(i, [null, null, formatNumber(d.commissionPct), pw.words], 'provízia v %');
        if (replace.has(i)) replace.set(i, replaceInParagraph(replace.get(i)!, new RegExp(`(?<=${pw.words}[ \\u00a0]+)percent(?=\\))`), () => pw.unit).xml);
        // Provízia je v percentách: pevná suma („…… EUR (slovom: …… eur) /“) a poznámka o výbere spôsobu sa vynechajú.
        if (replace.has(i)) {
          let x = replace.get(i)!;
          const a = replaceInParagraph(x, /[ \u00a0]*[.…]{3,}[ \u00a0]*EUR[ \u00a0]*\(slovom:[ \u00a0]*[.…]{3,}[ \u00a0]*eur\)[ \u00a0]*\/[ \u00a0]*/, () => ' ');
          const b = replaceInParagraph(a.xml, /[ \u00a0]*\(pozn\.: vybrať si len jeden spôsob[^)]*\)/, () => '');
          x = b.xml;
          replace.set(i, x);
          if (!a.count) warnings.push('Pri provízii nechajte len jeden spôsob (pevná suma alebo percentá), druhý prečiarknite.');
        }
      }
      if (d.variant.transaction === 'prenajom' && d.commissionEur != null && d.commissionEur > 0) {
        fill(i, [formatNumber(d.commissionEur), d.commissionEurWords ?? null], 'provízia v EUR');
      }
      if (/nie je platiteľom DPH \/ Záujemca berie na vedomie/.test(p.text)) {
        const vat = d.broker?.vatPayer;
        if (vat == null) warnings.push('Pri DPH v článku o provízii prečiarknite nehodiacu sa možnosť (platiteľ / neplatiteľ DPH).');
        else {
          const cur = replace.get(i) ?? p.xml;
          const r = vat
            ? replaceInParagraph(cur, /Sprostredkovateľ nie je platiteľom DPH \/ /, () => '')
            : replaceInParagraph(cur, /[ \u00a0]*\/[ \u00a0]*Záujemca berie na vedomie, že Sprostredkovateľ je platiteľom DPH[^.]*\./, () => '.');
          if (r.count) { replace.set(i, r.xml); filled.push('DPH'); }
        }
      }
    } else if (/^Strany sa dohodli, že túto Dohodu uzatvárajú na dobu/.test(p.text)) {
      if (d.validUntil) fill(i, [d.validUntil], 'doba platnosti');
    } else if (/^V \.{3,}.*dňa/.test(p.text) || /^V \S.* dňa \.{3,}/.test(p.text)) {
      const placeBlank = /^V \.{3,}/.test(p.text);
      fill(i, placeBlank ? [signPlace, d.signDate] : [d.signDate], 'miesto a dátum podpisu');
    }
  });

  if (replace.size) {
    let k = 0;
    out = out.replace(/<w:p[ >][\s\S]*?<\/w:p>/g, (m) => {
      const r = replace.get(k++);
      return r === undefined ? m : r;
    });
  }
  out = polishParagraphs(out, commonFixes(d.lv ? muni : null)).xml;
  if (d.lv && hasCityDistricts(muni) && !d.cityPart) warnings.push('Nehnuteľnosť je v meste s mestskými časťami: doplňte mestskú časť.');
  if (d.lv && lvIsSplit(d.lv)) warnings.push(`Stavba je na LV č. ${d.lv.buildingLvNo} a pozemok na LV č. ${d.lv.landLvNo}. V zmluve sú uvedené obe čísla, skontrolujte vetu o liste vlastníctva.`);
  return { xml: out, filled: [...new Set(filled)], warnings };
}

/** Celý .docx: rozbalí, vyplní document.xml, zabalí späť. Ostatné časti dokumentu ostanú bajt po bajte rovnaké. */
/** Červená farba písma (FF0000, C00000 …), ktorou šablóny značia miesta na doplnenie. */
const RED_COLOR = /<w:color\b[^>]*w:val="([0-9A-Fa-f]{6})"[^>]*\/>/g;
const isRed = (hex: string) => { const n = parseInt(hex, 16); return (n >> 16) >= 0xc0 && ((n >> 8) & 0xff) <= 0x40 && (n & 0xff) <= 0x40; };
const unmark = (rPr: string) => rPr.replace(/<w:highlight\b[^>]*\/>/g, '').replace(RED_COLOR, (m, hex: string) => (isRed(hex) ? '' : m));
const BLANK_RUN = /(\.{3,}|…+)/;
/** Voľba v lomkách, ktorú vyberá maklér (napr. „/podielového spoluvlastníctva, každý v podiele ½/“); zlomky a čísla parciel nie. */
const SLASH_CHOICE = /\/[^/\d]{4,}[^/]*\//g;

/**
 * Šablóny značia miesta na doplnenie žltým zvýraznením a červeným písmom. Vo vygenerovanom dokumente je doplnený
 * aj predvolený text čierny a bez zvýraznenia; označené ostanú len bodky na ručné doplnenie a voľby v lomkách.
 * (Prvý parameter, šablóna, ostáva kvôli volaniam; dnes sa nepoužíva.)
 */
export function clearFilledHighlights(_templateXml: string, outXml: string): string {
  return outXml.replace(/<w:p[ >][\s\S]*?<\/w:p>/g, (pXml) => {
    if (!pXml.includes('<w:highlight') && !/<w:color\b[^>]*w:val="[0-9A-Fa-f]{6}"/.test(pXml)) return pXml;
    // Rozsahy volieb v lomkách v texte odseku: behy, ktoré do nich zasahujú, ostanú označené.
    const full = paraText(pXml);
    const keep: [number, number][] = [...full.matchAll(SLASH_CHOICE)].map((m) => [m.index!, m.index! + m[0].length]);
    let pos = 0;
    return pXml.replace(/<w:r[ >][\s\S]*?<\/w:r>/g, (rXml) => {
      const text = paraText(rXml);
      const start = pos;
      pos += text.length;
      if (!text || keep.some(([a, b]) => start < b && pos > a)) return rXml;
      const rPrM = rXml.match(/<w:rPr>[\s\S]*?<\/w:rPr>/);
      if (!rPrM) return rXml;
      const rPr = rPrM[0];
      const plainRPr = unmark(rPr);
      if (plainRPr === rPr) return rXml;
      if (!BLANK_RUN.test(text)) return rXml.replace(rPr, plainRPr);
      // Beh s doplneným textom aj bodkami (napr. „…, e-mail: a@b.sk, tel.: .......“): označené ostanú len bodky.
      const parts = rXml.match(/^(<w:r\b[^>]*>)<w:rPr>[\s\S]*?<\/w:rPr><w:t(?: [^>]*)?>[^<]*<\/w:t><\/w:r>$/);
      if (!parts || !/[^\s.…]/.test(text)) return rXml;
      const open = parts[1]!;
      return text.split(BLANK_RUN).filter((seg) => seg !== '')
        .map((seg) => `${open}${BLANK_RUN.test(seg) ? rPr : plainRPr}<w:t xml:space="preserve">${encode(seg)}</w:t></w:r>`).join('');
    });
  });
}

export function fillContractDocx(docx: Uint8Array, d: ContractData): { bytes: Uint8Array; filled: string[]; warnings: string[] } {
  let files: Record<string, Uint8Array>;
  try { files = unzipSync(docx); } catch { throw new TemplateError('Šablóna nie je platný Word dokument.'); }
  const doc = files['word/document.xml'];
  if (!doc) throw new TemplateError('Šablóna nie je platný Word dokument.');
  const src = strFromU8(doc);
  const r = fillContractXml(src, d);
  files['word/document.xml'] = strToU8(clearFilledHighlights(src, r.xml));
  return { bytes: zipSync(files, { level: 6 }), filled: r.filled, warnings: r.warnings };
}
