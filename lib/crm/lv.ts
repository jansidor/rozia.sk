/**
 * Čítanie výpisu listu vlastníctva (LV) z katastra SR, ktorý maklér nahrá pri nábore.
 *
 * Vstup je text: z PDF s textovou vrstvou (výpis z katasterportal.sk / ESKN, text vytiahne pdf.js v prehliadači)
 * alebo z uloženého HTML výpisu. Skenované PDF (obrázok) text nemá a tu sa nespracuje.
 *
 * Výsledok je vždy NÁVRH na kontrolu maklérom, nikdy sa neukladá sám. Rodné čísla sa z výstupu vždy odstránia
 * (do CRM ich nepotrebujeme, overenie totožnosti ide cez AML). Čo parser nenašiel, ostane prázdne a pribudne upozornenie.
 */

import { z } from 'zod';

export interface LvParcel { register: 'C' | 'E' | '?'; number: string; areaM2: number | null; kind: string }
export interface LvBuilding { supisne: string; parcel: string; description: string }
export interface LvUnit { entrance: string | null; floor: string | null; number: string; commonShare: string | null }
export interface LvOwner {
  order: number; name: string; detail: string; share: string; birthDate: string | null;
  /** Kľúč bytu (`vchod|číslo`), ak je vlastník na LV celého bytového domu zapísaný v bloku konkrétneho bytu. */
  unit?: string | null;
  /** Poradové číslo na LV (`order` sa po zlúčení zápisov prečísluje); podľa neho sa k vlastníkovi priraďujú ťarchy. */
  lvOrder?: number;
  /** Podiely jednej osoby na viacerých LV (pri zlúčení súborov z rôznych LV): osoba je v zozname raz. */
  shares?: { lvNo: string | null; share: string }[];
}
export const unitKey = (u: Pick<LvUnit, 'entrance' | 'number'>) => `${u.entrance ?? ''}|${u.number}`;

export interface LvData {
  lvNo: string | null;
  district: string | null;
  municipality: string | null;
  cadastralArea: string | null;
  parcels: LvParcel[];
  buildings: LvBuilding[];
  units: LvUnit[];
  owners: LvOwner[];
  encumbrances: string[];
  hasPlomba: boolean;
  warnings: string[];
  /** Pri zlúčení súborov z rôznych LV: čo je na ktorom LV (podľa toho sa vyberá podiel a číslo LV pre typ nehnuteľnosti). */
  sources?: { lvNo: string; buildings: boolean; parcels: boolean; units: boolean }[];
  /** Stav údajov („Údaje platné k“) výpisu, RRRR-MM-DD; null, ak sa vo výpise nenašiel. Pri viacerých súboroch najstarší. */
  asOf?: string | null;
  /** Pri výpisoch z viacerých LV stav údajov každého LV zvlášť (najstarší zo súborov toho LV). */
  asOfByLv?: { lvNo: string; asOf: string | null }[];
}

/** „Údaje platné k : 30.12.2025 18:00:00“ → „2025-12-30“. Dátum vyhotovenia sa nepoužíva, rozhoduje stav údajov. */
export function parseDataAsOf(text: string): string | null {
  const m = text.match(/Údaje\s+platné\s+k\s*:?\s*(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})/i);
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
const oldest = (dates: (string | null | undefined)[]): string | null => (dates.some((d) => !d) ? null : dates.reduce<string | null>((a, d) => (a == null || d! < a ? d! : a), null));

/** Minimálna dĺžka textu, pod ktorou ide skoro iste o sken bez textovej vrstvy. */
export const MIN_TEXT = 120;
export const MAX_LV_BYTES = 10 * 1024 * 1024;

/** Rodné číslo (s lomkou aj bez) a IČO-podobné 10-ciferné čísla po „r.č.“ – vždy preč. */
const BIRTH_NO = /\b\d{2}[0156]\d[0-3]\d\s*\/?\s*\d{3,4}\b/g;
export const stripBirthNumbers = (s: string) => s.replace(/(rodné\s+číslo|(?<!\p{L})r\.\s*č\.)\s*:?\s*/giu, '').replace(BIRTH_NO, '').replace(/,\s*,/g, ',').replace(/\s{2,}/g, ' ').trim();

/** HTML výpis → riadkový text (bloky a bunky tabuľky oddelené, entity dekódované). */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h\d|table|section)>/gi, '\n')
    .replace(/<\/t[dh]>/gi, '   ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)));
}

const clean = (s: string | undefined | null) => (s ?? '').replace(/\s+/g, ' ').trim() || null;
const num = (s: string) => {
  const n = Number(s.replace(/\s/g, ''));
  return Number.isFinite(n) ? n : null;
};

/** Hodnota za „Kľúč:“ do konca riadku alebo do ďalšieho stĺpca (2+ medzery). */
function header(text: string, key: RegExp): string | null {
  const m = text.match(new RegExp(`${key.source}\\s*:\\s*(?:\\d{3,6}\\s+(?=\\D))?([^\\n]+?)(?=\\s{2,}|\\s+(?:Dátum|Čas|Údaje|Obec|Okres|Katastr[áa]lne)\\b|\\n|$)`, 'i'));
  // Nový výpis (ESKN) a cica.vugk.sk majú pred názvom kód („508 Ružomberok“, „832871 Lisková“), pri cica s viacerými medzerami.
  return clean(m?.[1]);
}

/** Text rozdelený na časti A, B, C (ostatné = hlavička). Povolí aj „Č A S Ť  B“ s medzerami. */
function sections(text: string): { head: string; a: string; b: string; c: string } {
  const re = /Č\s?A\s?S\s?Ť\s+([ABC])\s*:/gi;
  const marks: { part: string; at: number; end: number }[] = [];
  for (const m of text.matchAll(re)) marks.push({ part: m[1]!.toUpperCase(), at: m.index!, end: m.index! + m[0].length });
  const out = { head: marks.length ? text.slice(0, marks[0]!.at) : text, a: '', b: '', c: '' };
  marks.forEach((m, i) => {
    const body = text.slice(m.end, marks[i + 1]?.at ?? text.length);
    const key = m.part.toLowerCase() as 'a' | 'b' | 'c';
    out[key] += `${body}\n`;
  });
  return out;
}

function parseA(a: string): { parcels: LvParcel[]; buildings: LvBuilding[]; units: LvUnit[] } {
  const parcels: LvParcel[] = [];
  const buildings: LvBuilding[] = [];
  const units: LvUnit[] = [];
  let block: 'C' | 'E' | 'stavby' | 'byty' | null = null;
  let unit: Partial<LvUnit> = {};

  for (const raw of a.split('\n')) {
    const line = raw.replace(/ /g, ' ');
    if (/PARCELY\s+registra\s+[„"“”]?C[„"“”]?/i.test(line)) { block = 'C'; continue; }
    if (/PARCELY\s+registra\s+[„"“”]?E[„"“”]?/i.test(line)) { block = 'E'; continue; }
    if (/^\s*STAVBY\b/i.test(line)) { block = 'stavby'; continue; }
    if (/BYTY\s+A\s+NEBYTOV/i.test(line)) { block = 'byty'; continue; }
    if (/^\s*Legenda/i.test(line)) { block = block === 'byty' ? 'byty' : null; continue; }

    if (block === 'C' || block === 'E') {
      const m = line.match(/^\s*(\d+(?:\/\d+)?)\s+(\d{1,3}(?:[  ]?\d{3})*)\s+([A-Za-zÁ-žÀ-ÿ][^\d\n]*?)(?:\s{2,}|\s+\d|$)/);
      if (m) parcels.push({ register: block, number: m[1]!, areaM2: num(m[2]!), kind: clean(m[3]) ?? '' });
      // Druh pozemku sa v novom výpise zalomí na ďalší riadok („Zastavaná plocha“ / „a nádvorie“).
      else if (parcels.length && /^\s*[a-záäčďéíĺľňóôŕšťúýž][^\d:]*$/.test(line)) {
        const last = parcels[parcels.length - 1]!;
        last.kind = clean(`${last.kind} ${line}`) ?? last.kind;
      }
    } else if (block === 'stavby') {
      const m = line.match(/^\s*(\d+)\s+(\d+(?:\/\d+)?)\s+\d+\s+([^\n]*?)(?:\s{2,}\d+)*\s*$/);
      if (m) buildings.push({ supisne: m[1]!, parcel: m[2]!, description: clean(m[3]?.replace(/\s+\d+\s*$/, '')) ?? '' });
    } else if (block === 'byty') {
      const entrance = line.match(/Číslo\s+vchodu\s*:\s*(\S+)/i);
      const floor = line.match(/Číslo\s+poschodia\s*:\s*(\S+)/i);
      const no = line.match(/Číslo\s+(?:bytu|nebytového\s+priestoru)\s*:\s*(\S+)/i);
      const share = line.match(/Podiel\s+priestoru[^:]*:\s*(\d+\s*\/\s*\d+)/i);
      if (entrance) unit.entrance = entrance[1]!;
      if (floor) unit.floor = floor[1]!;
      if (no) unit.number = no[1]!;
      if (share) unit.commonShare = share[1]!.replace(/\s/g, '');
      if (unit.number && (share || /Podiel/i.test(line))) {
        units.push({ entrance: unit.entrance ?? null, floor: unit.floor ?? null, number: unit.number, commonShare: unit.commonShare ?? null });
        unit = { entrance: unit.entrance, floor: unit.floor };
      }
    }
  }
  if (unit.number) units.push({ entrance: unit.entrance ?? null, floor: unit.floor ?? null, number: unit.number, commonShare: unit.commonShare ?? null });
  return { parcels, buildings, units };
}

/** Slová, ktoré v Poznámkach, Iných údajoch či titule nadobudnutia znamenajú ťarchu alebo obmedzenie. */
const ENCUMBRANCE_WORDS = /záložn|exekúc|exekuč|vecn\S*\s+bremen|predkupn|zákaz\s+(?:scudz|zaťaž|nakladan)|dražb|konkurz|reštrukturaliz|zabezpeč|zádržn/i;
/** Bežné zápisy, ktoré nie sú ťarchou ani upozornením. */
const HARMLESS_NOTE = /^(právny\s+vzťah\s+k\s+(?:stavbe|pozemku)|zlúčenie\s+podielov|bez\s+zápisu)/i;
const NOTE_LABEL = /^\s*(Poznámky|Poznámka|Iné\s+údaje|Tituly\s+nadobudnutia)\b\s*:?\s*(.*)$/i;
const NOTE_STOP = /^\s*(Poznámky|Poznámka|Iné\s+údaje|Tituly\s+nadobudnutia|Správcovia|Nájomcovia|Iné\s+oprávnené|Por\.|ČASŤ|Legenda|Titul,|Počet\s|Vlastník\s+poradové|PARCELY|STAVBY|BYTY|Parcelné|Kód\s)/i;

/**
 * Zápisy v „Poznámkach“, „Iných údajoch“ a „Tituloch nadobudnutia“ mimo časti C.
 * Ťarcha býva zapísaná aj tu (napr. záložné právo alebo vecné bremeno z rozhodnutia), preto sa čítajú všetky takéto bloky:
 * s kľúčovým slovom ide medzi ťarchy, ostatné neprázdne zápisy sú upozornenie.
 */
export function noteEntries(text: string): { encumbrances: string[]; notes: string[] } {
  const lines = text.split('\n').map((l) => l.replace(/ /g, ' '));
  const encumbrances: string[] = [];
  const notes: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i]!.match(NOTE_LABEL);
    if (!m) continue;
    const isTitle = /^Tituly/i.test(m[1]!);
    const parts: string[] = m[2]!.trim() ? [m[2]!.trim()] : [];
    let j = i + 1;
    for (; j < lines.length && j < i + 12; j++) {
      const t = lines[j]!.trim();
      if (!t) { if (parts.length) break; continue; }
      if (NOTE_STOP.test(t) || PAGE_FOOTER.test(t)) break;
      parts.push(t);
    }
    i = Math.max(i, j - 1);
    const body = stripBirthNumbers(parts.join(' ').replace(/\s+/g, ' ').trim());
    if (!body || HARMLESS_NOTE.test(body)) continue;
    if (ENCUMBRANCE_WORDS.test(body)) encumbrances.push(`${isTitle ? 'Z titulu nadobudnutia' : 'Z poznámok LV'}: ${body.slice(0, 400)}`);
    else if (!isTitle) notes.push(body.slice(0, 200));
  }
  return { encumbrances: [...new Set(encumbrances)], notes: [...new Set(notes)] };
}

/** Hlavička bytu v časti B nového výpisu: „vchod  poschodie  číslo bytu  Podiel priestoru na spoločných …“. */
const UNIT_HEADER = /^\s*(\d+[A-Za-z]?)\s+(\S+)\s+(\d+[A-Za-z]?)\s+\D.*$/;

/** Byty v časti B nového výpisu: riadok „vchod  poschodie  číslo bytu“, podiel na spoločných častiach na samostatnom riadku. `lines` = čísla riadkov hlavičiek v `b`. */
function parseUnitsB(b: string): { units: LvUnit[]; lines: number[] } {
  const all = b.split('\n').map((l) => l.replace(/ /g, ' '));
  const at = all.findIndex((l) => /Počet\s+bytov/i.test(l));
  if (at < 0) return { units: [], lines: [] };
  // LV celého bytového domu má blok „vchod poschodie číslo“ + podiel pre každý byt, medzi nimi vlastníci.
  const units: LvUnit[] = [];
  const lines: number[] = [];
  for (let i = at; i < all.length; i++) {
    const line = all[i]!;
    const r = line.match(UNIT_HEADER);
    if (r && !/\//.test(line)) { units.push({ entrance: r[1]!, floor: r[2]!, number: r[3]!, commonShare: null }); lines.push(i); continue; }
    const sh = line.match(/^\s*(\d+\s*\/\s*\d+)\s*$/);
    const last = units[units.length - 1];
    if (sh && last && last.commonShare == null) last.commonShare = sh[1]!.replace(/\s/g, '');
  }
  return { units, lines };
}

const SHARE_END = /(\d+\s*\/\s*\d+)\s*$/;

function parseB(b: string): (LvOwner & { line: number })[] {
  const lines = b.split('\n').map((l) => l.replace(/ /g, ' '));
  const owners: (LvOwner & { line: number })[] = [];
  for (let i = 0; i < lines.length; i++) {
    const start = lines[i]!.match(/^\s*(\d{1,3})\s+(\S.*)$/);
    if (!start) continue;
    const i0 = i;
    // Riadok vlastníka môže pokračovať na ďalšom riadku; podiel (napr. „1 / 2“) je na konci.
    let body = start[2]!;
    let j = i;
    while (!SHARE_END.test(body) && j + 1 < lines.length && j - i < 2 && !/^\s*(\d{1,3}\s+\S|Dátum|Titul|Účastník|Iné|Poznámka)/i.test(lines[j + 1]!)) {
      j += 1;
      body += ` ${lines[j]!.trim()}`;
    }
    const share = body.match(SHARE_END);
    if (!share) continue;
    i = j;
    const beforeShare = body.slice(0, share.index).trim();
    // Zalomený riadok: „…, SR, Dátum narodenia:   1/1“ a dátum až na nasledujúcom riadku.
    const dateOnNextLine = /narodenia\s*:\s*$/i.test(beforeShare);
    // Zalomené „…, SR, Dátum“ / „narodenia:“ na ďalšom riadku (PDF z ESKN).
    const dateWordOnly = /[,\s]Dátum\s*$/i.test(beforeShare);
    let who = stripBirthNumbers(beforeShare.replace(/[,\s]*Dátum(?:\s+narodenia\s*:?)?\s*$/i, ''));
    // Výpis z cica.vugk.sk: na riadku je len poradové číslo a podiel, meno stojí na riadku nad ním.
    if (!who) {
      const parts: string[] = [];
      for (let k = i - 1; k >= 0 && parts.length < 3; k--) {
        const t = lines[k]!.trim();
        if (!t) { if (parts.length) break; continue; }
        if (/^(Por\.|Titul|pobytu|narodenia|Počet|ČASŤ)/i.test(t)) break;
        parts.unshift(t);
      }
      who = stripBirthNumbers(parts.join(' ').replace(/[,\s]*Dátum\s*$/i, '').trim());
    }
    const comma = who.indexOf(',');
    let name = clean(comma >= 0 ? who.slice(0, comma) : who) ?? '';
    let detail = clean(comma >= 0 ? who.slice(comma + 1) : '') ?? '';
    // Právnická osoba: „Firma, s.r.o., Ulica 1, …“ – právna forma patrí k názvu.
    const form = detail.match(/^(s\.\s?r\.\s?o\.|a\.\s?s\.|k\.\s?s\.|v\.\s?o\.\s?s\.|spol\.\s?s\s?r\.\s?o\.)\s*,?\s*/i);
    if (form) { name = `${name}, ${form[1]}`; detail = detail.slice(form[0].length); }
    // Dátum narodenia je v nasledujúcich riadkoch pred ďalším vlastníkom.
    let birthDate: string | null = body.match(/Dátum\s+narodenia\s*:\s*(\d{1,2}\.\s?\d{1,2}\.\s?\d{4})/i)?.[1]?.replace(/\s/g, '') ?? null;
    for (let k = i + 1; birthDate == null && k < Math.min(lines.length, i + 6); k++) {
      if (/^\s*\d{1,3}\s+\S/.test(lines[k]!) && SHARE_END.test(lines[k]!)) break;
      const d = lines[k]!.match(/(?:Dátum\s+)?narodenia\s*:\s*(\d{1,2}\.\s?\d{1,2}\.\s?\d{4})/i)
        ?? (dateOnNextLine ? lines[k]!.match(/^\s*(\d{1,2}\.\s?\d{1,2}\.\s?\d{4})\b/) : null);
      if (d) { birthDate = d[1]!.replace(/\s/g, ''); break; }
    }
    // ESKN uvádza neznámy dátum ako „Dátum narodenia: -“ a pri niektorých osobách „(dat. nar. 23.02.1943)“ priamo za menom.
    const inName = name.match(/\s*\(\s*dat\.\s*nar\.\s*(\d{1,2}\.\s?\d{1,2}\.\s?\d{4})\s*\)\s*/i);
    if (inName) {
      name = clean(name.replace(inName[0], ' ')) ?? name;
      birthDate ??= inName[1]!.replace(/\s/g, '');
    }
    detail = clean(detail.replace(/(?:^|,\s*)Dátum\s+narodenia\s*:\s*-?\s*$/i, '').replace(/[,\s]+$/, '')) ?? '';
    // PDF z ESKN zalomí adresu za „PSČ“ a PSČ stojí až na riadku pod podielom („…, Ružomberok, PSČ   1/2“ / „034 01, SR, Dátum narodenia: …“).
    if (/PSČ\s*$/i.test(detail)) {
      const zip = lines.slice(i + 1, i + 3).map((l) => l.match(/^\s*(\d{3}\s?\d{2})(?=[,\s]|$)/)).find(Boolean);
      if (zip) detail = `${detail} ${zip[1]}`;
    }
    if (name && !/^(Priezvisko|Poradové)/i.test(name)) {
      owners.push({ order: Number(start[1]), lvOrder: Number(start[1]), name, detail, share: share[1]!.replace(/\s/g, ''), birthDate, line: i0 });
    }
  }
  return owners;
}

/** Pätička strany („1 z 2“) a opakovaná poznámka výpisu; nie sú to údaje. */
const PAGE_FOOTER = /^\s*(\d{1,3}\s+z\s+\d{1,3}(?:\s+\d{1,2}\.\s?\d{1,2}\.\s?\d{4},?\s+\d{1,2}:\d{2})?|Výpis\s+je\s+nepoužiteľný.*|V\s*Ý\s*P\s*I\s*S\s+JE\s+NEPOUŽITEĽNÝ.*)\s*$/i;
/** Hlavička opakovaná na každej strane výpisu z cica.vugk.sk („LV 1331 https://cica.vugk.sk/LV_ED.aspx“). */
const PAGE_HEADER = /^\s*LV\s+\d+\s+https?:\/\/\S+\s*$/i;
/** Hlavička a pätička strán sa zo vstupu vyhodia hneď, aby sa nikdy nedostali do zápisov, ktoré pokračujú na ďalšej strane. */
const stripPageFurniture = (t: string) => t.split('\n').filter((l) => !PAGE_FOOTER.test(l) && !PAGE_HEADER.test(l)).join('\n');

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

/** Ten istý vlastník zapísaný viackrát (každý zápis má iný titul nadobudnutia): podiely sa sčítajú, 1/2 + 1/2 → 1/1. */
function mergeSameOwner(owners: LvOwner[]): LvOwner[] {
  const out: LvOwner[] = [];
  for (const o of owners) {
    const key = (x: LvOwner) => `${x.name.toLowerCase().replace(/\s+/g, ' ')}|${x.birthDate ?? ''}|${x.unit ?? ''}`;
    const prev = out.find((x) => key(x) === key(o) && x.birthDate != null);
    if (!prev) { out.push({ ...o }); continue; }
    const [a, b] = prev.share.split('/').map(Number) as [number, number];
    const [c, d] = o.share.split('/').map(Number) as [number, number];
    if (!b || !d) { out.push({ ...o }); continue; }
    const num = a * d + c * b, den = b * d, g = gcd(num, den);
    prev.share = `${num / g}/${den / g}`;
  }
  return out.map((o, i) => ({ ...o, order: i + 1 }));
}

/**
 * Nový výpis (ESKN) má časť C ako tabuľku „K nehnuteľnosti / K vlastníkovi – Obsah“ bez poradových čísel:
 * riadok začína „Vlastník poradové číslo 17“ alebo „- Pre všetkých vlastníkov:“ a zápis sa končí „- V 460/06;“.
 */
const ESKN_C_START = /^\s*(?:-\s*Pre\s+všetkých\s+vlastníkov\s*:|Vlastník\s+poradové\s+číslo\s+\d+)/im;

function parseCEskn(c: string): string[] {
  const out: string[] = [];
  let cur: string | null = null;
  for (const raw of c.split('\n')) {
    const line = raw.replace(/ /g, ' ').trim();
    if (!line || /^K\s+nehnuteľnosti\s+Obsah\b/i.test(line) || /^K\s+vlastníkovi$/i.test(line)) continue;
    if (/^(Iné\s+údaje|Poznámka|Ostatné\s+údaje|Ďalšie\s+údaje)/i.test(line)) break;
    const owner = line.match(/^Vlastník\s+poradové\s+číslo\s+(\d+)\s*(.*)$/i);
    if (owner || /^-\s*Pre\s+všetkých\s+vlastníkov\s*:/i.test(line)) {
      if (cur) out.push(cur);
      cur = owner ? `Vlastník č. ${owner[1]}: ${owner[2]}`.trim() : 'Všetci vlastníci:';
    } else if (cur) {
      cur += ` ${line}`;
    }
  }
  if (cur) out.push(cur);
  return out.map((t) => stripBirthNumbers(t).slice(0, 400));
}

function parseC(c: string): string[] {
  const body = c.split('\n').filter((l) => !PAGE_FOOTER.test(l)).join('\n');
  if (/Bez\s+(zápisu|t[ií]arch)/i.test(body) && !/^\s*\d{1,3}\s+\S/m.test(body)) return [];
  c = body;
  if (ESKN_C_START.test(c)) return parseCEskn(c);
  const out: string[] = [];
  let cur: string | null = null;
  for (const raw of c.split('\n')) {
    const line = raw.replace(/ /g, ' ');
    if (/^\s*(Iné\s+údaje|Poznámka|Ostatné\s+údaje|Ďalšie\s+údaje)/i.test(line)) break;
    const m = line.match(/^\s*\d{1,3}\s+(\S.*)$/);
    if (m) {
      if (cur) out.push(cur);
      cur = m[1]!.trim();
    } else if (cur && line.trim()) {
      cur += ` ${line.trim()}`;
    }
  }
  if (cur) out.push(cur);
  return out.map((t) => stripBirthNumbers(t).slice(0, 400));
}

type LvCore = Pick<LvData, 'lvNo' | 'parcels' | 'buildings' | 'units' | 'owners' | 'encumbrances' | 'hasPlomba'>;

/** Upozornenia podľa toho, čo sa v LV našlo (rovnaké pre jeden súbor aj pre zlúčené súbory). */
function dataWarnings(d: LvCore, notLv: boolean): string[] {
  const w: string[] = [];
  if (!d.lvNo) w.push('Nenašli sme číslo listu vlastníctva.');
  if (notLv) w.push('Nenašli sme časti A a B. Je to výpis z listu vlastníctva?');
  if (d.owners.length === 0) w.push('Nenašli sme vlastníkov (časť B). Doplňte klienta ručne.');
  if (d.parcels.length === 0 && d.buildings.length === 0 && d.units.length === 0) w.push('Nenašli sme parcely ani stavby (časť A).');
  if (d.hasPlomba) w.push('Na LV je plomba: prebieha konanie (napr. vklad). Pred zmluvou overte stav na katastri.');
  if (d.encumbrances.length > 0) w.push(`Na LV sú ťarchy (${d.encumbrances.length}). Skontrolujte ich v časti C.`);
  const byUnit = d.units.length > 1 && d.owners.length > 0 && d.owners.every((o) => o.unit);
  if (byUnit) w.push(`LV obsahuje ${d.units.length} bytov. Zmluva sa vyplní pre byt vybraného klienta a len pre vlastníkov tohto bytu.`);
  else if (d.units.length > 1) w.push(`LV obsahuje ${d.units.length} bytov: vlastníci patria k jednotlivým bytom. Pre mandát použite výpis len pre konkrétny byt.`);
  if (d.owners.length > 1 && !byUnit) w.push(`Vlastníkov je ${d.owners.length}: zmluvu musia podpísať všetci alebo splnomocnenec.`);
  return w;
}

export function parseLvText(input: string): LvData {
  const text = stripPageFurniture(input.replace(/\r\n?/g, '\n').normalize('NFC'));
  const warnings: string[] = [];
  const empty: LvData = {
    lvNo: null, district: null, municipality: null, cadastralArea: null, parcels: [], buildings: [], units: [], owners: [],
    encumbrances: [], hasPlomba: false, warnings,
  };
  if (text.replace(/\s/g, '').length < MIN_TEXT) {
    warnings.push('Súbor neobsahuje čitateľný text (pravdepodobne sken). Údaje vyplňte ručne.');
    return empty;
  }
  const s = sections(text);
  const lvNo = text.match(/LIST(?:U)?\s+VLASTN[ÍI]CTVA\s*(?:č\.|číslo|c\.)?\s*:?\s*(\d+)/i)?.[1] ?? null;
  const a = parseA(s.a);
  const { parcels, buildings } = a;
  const bUnits = parseUnitsB(s.b);
  const units = a.units.length ? a.units : bUnits.units;
  // LV celého bytového domu: vlastník patrí k bytu, v ktorého bloku je zapísaný.
  const rawOwners = parseB(s.b).map(({ line, ...o }) => {
    if (a.units.length || bUnits.units.length < 2) return o;
    const k = bUnits.lines.filter((l) => l < line).length - 1;
    return k >= 0 ? { ...o, unit: unitKey(bUnits.units[k]!) } : o;
  });
  const owners = mergeSameOwner(rawOwners);
  const noteInfo = noteEntries(s.a || s.b ? `${s.head}\n${s.a}\n${s.b}` : text);
  const cEnc = parseC(s.c);
  // Poznámky často len opakujú ťarchy z časti C; do zoznamu idú, len ak časť C nič nenašla.
  const encumbrances = cEnc.length ? cEnc : noteInfo.encumbrances;
  const hasPlomba = /\bplomb/i.test(text);

  const data = { lvNo, parcels, buildings, units, owners, encumbrances, hasPlomba };
  warnings.push(...dataWarnings(data, !s.a && !s.b));
  const sum = owners.filter((o) => !o.unit).reduce<[number, number]>(([n, d], o) => {
    const [a, b] = o.share.split('/').map(Number) as [number, number];
    return b ? [n * b + a * d, d * b] : [n, d];
  }, [0, 1]);
  const g = gcd(sum[0], sum[1]) || 1;
  const partial = /ČIASTOČNÝ|nevyžiadaní/i.test(text.split(/\n\s*Legenda/i)[0]!) || (owners.length > 0 && !owners.some((o) => o.unit) && sum[0] / g !== sum[1] / g && sum[0] < sum[1]);
  if (partial && owners.length > 0 && !owners.some((o) => o.unit)) {
    warnings.push(`Výpis je čiastočný${lvNo ? ` (LV č. ${lvNo})` : ''}: podiely uvedených vlastníkov dávajú ${sum[0] / g}/${sum[1] / g}, nie celok. Ostatných vlastníkov doplňte z úplného LV.`);
  }
  if (!cEnc.length && noteInfo.encumbrances.length) warnings.push('Ťarcha je zapísaná aj v Poznámkach alebo v tituloch nadobudnutia mimo časti C. Prečítajte si ju pred zmluvou.');
  else if (noteInfo.notes.length) warnings.push(`V Poznámkach alebo Iných údajoch LV je zápis: „${noteInfo.notes[0]}“${noteInfo.notes.length > 1 ? ` (a ďalšie ${noteInfo.notes.length - 1})` : ''}. Skontrolujte, či nejde o ťarchu.`);
  if (!encumbrances.length && /záložn\S*\s+prav|vecn\S*\s+bremen|exekúc/i.test(text.split(/\n\s*Legenda/i)[0]!)) {
    warnings.push('V texte LV sa spomína záložné právo, vecné bremeno alebo exekúcia, no nevieme ju zaradiť. Skontrolujte ťarchy priamo na LV.');
  }
  const noLand = text.match(/Právny\s+vzťah\s+k\s+pozemku\s+parcelné\s+číslo\s+(\S+)[\s\S]{0,80}?nie\s+je\s+evidovaný/i);
  const landElsewhere = text.match(/Právny\s+vzťah\s+k\s+pozemku\s+parcelné\s+číslo\s+(\S+)[\s\S]{0,80}?je\s+evidovaný\s+na\s+liste\s+vlastníctva\s+č\.?\s*(\d+)/i);
  if (landElsewhere) warnings.push(`Pozemok pod stavbou (parc. č. ${landElsewhere[1]}) je na LV č. ${landElsewhere[2]}. Jeho druh, výmeru a vlastníkov doplňte z toho LV.`);
  // Stavba na pozemku z tohto LV, no samotná stavba je na inom LV (bežné pri pozemku s domom zapísanom zvlášť).
  const buildingElsewhere = text.match(/právny\s+vzťah\s+k\s+stavbe\s+súpisné\s+číslo\s+(\d+)\s+na\s+parcele\s+(\S+)\s+je\s+evidovaný\s+na\s+LV\s+(?:č\.?\s*)?(\d+)/i);
  if (buildingElsewhere) warnings.push(`Stavba súp. č. ${buildingElsewhere[1]} na parcele ${buildingElsewhere[2]} je na LV č. ${buildingElsewhere[3]}. Jej popis a vlastníkov doplňte z toho LV.`);
  if (noLand) warnings.push(`Pozemok pod stavbou (parc. č. ${noLand[1]}) nie je na LV evidovaný. Jeho druh a výmeru doplňte ručne.`);

  return {
    lvNo,
    district: header(s.head || text, /Okres/),
    municipality: header(s.head || text, /Obec/),
    cadastralArea: header(s.head || text, /Katastr[áa]lne\s+územie/),
    parcels, buildings, units, owners, encumbrances, hasPlomba, warnings,
    asOf: parseDataAsOf(text),
  };
}

const uniqBy = <T,>(items: T[], key: (t: T) => string): T[] => {
  const seen = new Set<string>();
  return items.filter((t) => { const k = key(t); if (seen.has(k)) return false; seen.add(k); return true; });
};

/**
 * Zlúčenie výpisov LV, ktorý je rozdelený do viacerých súborov (napr. časť A a B zvlášť, alebo viac strán po stiahnutí zvlášť).
 * Hlavička sa berie z prvého súboru, ktorý ju má; parcely, stavby, byty, vlastníci a ťarchy sa spoja bez duplicít.
 * Upozornenia sa prepočítajú nad zlúčenými údajmi (chýbajúci vlastník v jednom súbore nevadí, ak je v druhom).
 */
export function mergeLv(parts: LvData[], names: string[] = []): LvData {
  if (parts.length === 1) return parts[0]!;
  const first = <K extends 'lvNo' | 'district' | 'municipality' | 'cadastralArea'>(k: K) => parts.map((p) => p[k]).find((v) => v != null) ?? null;
  const lvNos = [...new Set(parts.map((p) => p.lvNo).filter((v): v is string => !!v))];
  const merged = {
    lvNo: first('lvNo'), district: first('district'), municipality: first('municipality'), cadastralArea: first('cadastralArea'),
    parcels: uniqBy(parts.flatMap((p) => p.parcels), (x) => `${x.register}|${x.number}`),
    buildings: uniqBy(parts.flatMap((p) => p.buildings), (x) => `${x.supisne}|${x.parcel}`),
    units: uniqBy(parts.flatMap((p) => p.units), (x) => `${x.entrance ?? ''}|${x.number}`),
    owners: mergeOwnersAcrossLv(parts),
    encumbrances: uniqBy(parts.flatMap((p) => p.encumbrances), (x) => x),
    hasPlomba: parts.some((p) => p.hasPlomba),
  };
  const warnings: string[] = [];
  parts.forEach((p) => p.warnings.filter((w) => w.startsWith('Výpis je čiastočný')).forEach((w) => { if (!warnings.includes(w)) warnings.push(w); }));
  parts.forEach((p, i) => p.warnings.filter((w) => w.startsWith('Súbor neobsahuje')).forEach((w) => warnings.push(`${names[i] ?? `Súbor ${i + 1}`}: ${w}`)));
  const empty = (p: LvData) => !p.lvNo && !p.owners.length && !p.parcels.length && !p.buildings.length && !p.units.length;
  warnings.push(...dataWarnings(merged, parts.every(empty)));
  const sources = lvNos.map((no) => {
    const ps = parts.filter((p) => p.lvNo === no);
    return { lvNo: no, buildings: ps.some((p) => p.buildings.length > 0), parcels: ps.some((p) => p.parcels.length > 0), units: ps.some((p) => p.units.length > 0) };
  });
  if (lvNos.length > 1) {
    const what = sources.map((x) => `č. ${x.lvNo} (${x.units ? 'byt' : x.buildings && x.parcels ? 'dom a pozemok' : x.buildings ? 'dom' : x.parcels ? 'pozemok' : 'bez nehnuteľností'})`).join(', ');
    warnings.push(`Súbory sú z rôznych listov vlastníctva: ${what}. Podiel a číslo LV sa do zmluvy vyberú podľa typu nehnuteľnosti, ostatné skontrolujte.`);
  }
  // Stav údajov: ak niektorému súboru dátum chýba, neznámy je aj výsledok (nepoužije sa dátum z iného súboru).
  const byLv = lvNos.map((no) => ({ lvNo: no, asOf: oldest(parts.filter((p) => p.lvNo === no).map((p) => p.asOf)) }));
  const asOf = oldest(parts.map((p) => p.asOf));
  return { ...merged, warnings, asOf, ...(lvNos.length > 1 ? { sources, asOfByLv: byLv } : {}) };
}

/**
 * Vlastníci zo všetkých súborov. Tá istá osoba (rovnaké meno a dátum narodenia) na viacerých LV je v zozname raz,
 * s podielom na každom LV v `shares`; `share` je podiel na prvom LV. Bez dátumu narodenia sa osoby nespájajú (len rovnaký podiel).
 */
function mergeOwnersAcrossLv(parts: LvData[]): LvOwner[] {
  const out: LvOwner[] = [];
  for (const p of parts) {
    for (const o of p.owners) {
      const same = out.find((x) => x.name.toLowerCase().replace(/\s+/g, ' ') === o.name.toLowerCase().replace(/\s+/g, ' ')
        && (x.unit ?? '') === (o.unit ?? '') && (o.birthDate != null ? x.birthDate === o.birthDate : x.share === o.share));
      if (!same) { out.push({ ...o, shares: [{ lvNo: p.lvNo, share: o.share }] }); continue; }
      const list = same.shares ?? [];
      if (!list.some((x) => x.lvNo === p.lvNo && x.share === o.share)) list.push({ lvNo: p.lvNo, share: o.share });
      same.shares = list;
    }
  }
  return out.map((o, i) => ({ ...o, order: i + 1, ...(o.shares && o.shares.length < 2 ? { shares: undefined } : {}) }))
    .map(({ shares, ...o }) => (shares ? { ...o, shares } : o));
}

/** Číslo LV, z ktorého sa berie podiel a číslo LV pre daný typ nehnuteľnosti (dom a byt: LV so stavbou, pozemok: LV s parcelami). */
export function primaryLvNo(lv: Pick<LvData, 'lvNo' | 'sources'>, propertyType: string | null | undefined): string | null {
  const src = lv.sources;
  if (!src || src.length < 2) return lv.lvNo;
  const pick = propertyType === 'pozemky' ? src.find((x) => x.parcels) : src.find((x) => x.buildings || x.units);
  return pick?.lvNo ?? lv.lvNo;
}

/** Podiel vlastníka na LV, ktorý patrí k typu nehnuteľnosti (pri zlúčených LV), inak jeho podiel. */
export function ownerShareFor(lv: Pick<LvData, 'lvNo' | 'sources'>, o: LvOwner, propertyType: string | null | undefined): string {
  if (!o.shares) return o.share;
  const no = primaryLvNo(lv, propertyType);
  return o.shares.find((x) => x.lvNo === no)?.share ?? o.share;
}

/** Text podielov na zobrazenie: „pozemok 5/27 (LV 29), dom 1/3 (LV 1855)“ alebo len „5/27“. Druh podľa toho, čo LV obsahuje. */
export const sharesLabel = (o: LvOwner, lv?: Pick<LvData, 'sources'>): string => {
  if (!o.shares || o.shares.length < 2) return o.share;
  return o.shares.map((x) => {
    const src = lv?.sources?.find((y) => y.lvNo === x.lvNo);
    const kind = !src ? '' : src.units ? 'byt ' : src.buildings && src.parcels ? 'dom a pozemok ' : src.buildings ? 'dom ' : src.parcels ? 'pozemok ' : '';
    return `${kind}${x.share} (LV ${x.lvNo ?? '?'})`;
  }).join(', ');
};

/** Návrh údajov náboru z LV: číslo LV, parcela, výmera (len pri pozemkoch súčet parciel), adresa a poznámka pre kartu. */
export function mandateDraftFromLv(full: LvData, propertyType: string | null, ownerIndex = 0): {
  lvNo: string; parcelNo: string; areaM2: string; address: string; note: string;
} {
  const lv = scopeLv(full, ownerIndex).lv;
  const parcelNo = lv.buildings[0]?.parcel ?? lv.parcels[0]?.number ?? '';
  const mainLv = primaryLvNo(lv, propertyType) ?? lv.lvNo;
  const landArea = propertyType === 'pozemky' && lv.parcels.length > 0 && lv.parcels.every((p) => p.areaM2 != null)
    ? String(lv.parcels.reduce((a, p) => a + (p.areaM2 ?? 0), 0))
    : '';
  const town = (lv.municipality ?? '').toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());
  const unit = lv.units[0];
  const address = [town, lv.buildings[0] ? `súp. č. ${lv.buildings[0].supisne}` : '', unit ? `byt č. ${unit.number}` : ''].filter(Boolean).join(', ');
  const lines = [
    `Z LV č. ${lv.sources?.length ? lv.sources.map((x) => x.lvNo).join(', ') : (lv.lvNo ?? '?')}${lv.cadastralArea ? `, k. ú. ${lv.cadastralArea}` : ''}${lv.district ? `, okres ${lv.district}` : ''}.`,
    lv.owners.length ? `Vlastníci: ${lv.owners.map((o) => `${o.name} (${sharesLabel(o, lv)})`).join('; ')}.` : '',
    lv.parcels.length ? `Parcely: ${lv.parcels.map((p) => `${p.register} ${p.number}${p.areaM2 != null ? ` (${p.areaM2} m²)` : ''}`).join(', ')}.` : '',
    lv.buildings.length ? `Stavby: ${lv.buildings.map((b) => `súp. č. ${b.supisne} na parc. ${b.parcel}${b.description ? ` (${b.description})` : ''}`).join(', ')}.` : '',
    lv.units.length ? `Byty/NP: ${lv.units.map((u) => `č. ${u.number}${u.entrance ? `, vchod ${u.entrance}` : ''}${u.floor ? `, posch. ${u.floor}` : ''}`).join('; ')}.` : '',
    lv.encumbrances.length ? `Ťarchy: ${lv.encumbrances.join(' | ')}` : 'Ťarchy: v časti C a v Poznámkach sme nič nenašli (pred zmluvou overte aktuálny LV).',
    lv.hasPlomba ? 'POZOR: na LV je plomba.' : '',
  ].filter(Boolean);
  // Dom na jednom LV a pozemok na druhom: do karty náboru obe čísla, aby pracovný list nehovoril len o jednom z nich.
  const land = lv.sources?.find((x) => x.parcels)?.lvNo, bld = lv.sources?.find((x) => x.buildings || x.units)?.lvNo;
  const cardLv = land && bld && land !== bld ? (propertyType === 'pozemky' ? land : propertyType === 'byty' ? bld : `${bld} (stavba) a ${land} (pozemok)`) : mainLv;
  return { lvNo: cardLv ?? '', parcelNo, areaM2: landArea, address, note: lines.join('\n').slice(0, 2000) };
}

/**
 * Časť LV, ktorá sa ukladá k náboru (migrácia 0015) a slúži na vyplnenie zmluvy o sprostredkovaní.
 * Len popis nehnuteľnosti: vlastníci, rodné čísla ani ťarchy sa neukladajú.
 */
export type StoredLv = Pick<LvData, 'lvNo' | 'district' | 'municipality' | 'cadastralArea' | 'parcels' | 'buildings' | 'units'> & {
  /** Podiel klienta (vybraného vlastníka) na nehnuteľnosti, napr. „1/2“, a počet vlastníkov na LV (bez mien). Migrácia 0031. */
  ownerShare?: string | null;
  ownerCount?: number | null;
  /** Nehnuteľnosť je na dvoch LV (napr. dom na LV 1855, pozemok na LV 29): číslo LV a podiel klienta zvlášť pre pozemok a stavbu. Migrácia 0071. */
  landLvNo?: string | null;
  buildingLvNo?: string | null;
  landShare?: string | null;
  buildingShare?: string | null;
  /** Stav údajov výpisu (RRRR-MM-DD) a pri viacerých LV stav každého zvlášť. Migrácia 0073. */
  asOf?: string | null;
  asOfByLv?: { lvNo: string; asOf: string | null }[];
  /** Ťarchy z časti C LV (a z poznámok) ako texty; prázdne pole = nič sa nenašlo. Chýba pri starších uloženiach. Migrácia 0083. */
  encumbrances?: string[];
};

type DocKind = string | null | undefined;
const isHouse = (k: DocKind) => k === 'dom' || k === 'domy' || k === 'stavba' || k === 'stavby';

/** Nehnuteľnosť zapísaná na dvoch rôznych LV (pozemok na jednom, stavba na druhom). */
export const lvIsSplit = (lv: Pick<StoredLv, 'landLvNo' | 'buildingLvNo'> | null | undefined): boolean =>
  !!lv?.landLvNo && !!lv?.buildingLvNo && lv.landLvNo !== lv.buildingLvNo;

/**
 * Číslo LV do dokumentu podľa druhu nehnuteľnosti. Pri dome na dvoch LV „1855 (stavba) a č. 29 (pozemok)“,
 * aby zmluva netvrdila, že pozemok je na LV stavby. Druh: byt, dom, stavba, pozemok (aj množné čísla z formulára).
 */
export function lvNoFor(lv: StoredLv | null | undefined, kind: DocKind): string | null {
  if (!lv) return null;
  if (!lvIsSplit(lv)) return lv.lvNo;
  if (kind === 'pozemok' || kind === 'pozemky') return lv.landLvNo!;
  if (isHouse(kind)) return `${lv.buildingLvNo} (stavba) a č. ${lv.landLvNo} (pozemok)`;
  return lv.buildingLvNo!;
}

/** Podiel klienta do dokumentu podľa druhu: pri dome na dvoch LV oba („1/3 k stavbe a 5/27 k pozemku“), inak ten jeden. */
export function ownerShareForKind(lv: StoredLv | null | undefined, kind: DocKind): string | null {
  if (!lv) return null;
  if (!lvIsSplit(lv)) return lv.ownerShare ?? null;
  if (kind === 'pozemok' || kind === 'pozemky') return lv.landShare ?? null;
  if (!isHouse(kind)) return lv.buildingShare ?? null;
  if (!lv.buildingShare || !lv.landShare) return null;
  return lv.buildingShare === lv.landShare ? lv.buildingShare : `${lv.buildingShare} k stavbe a ${lv.landShare} k pozemku`;
}

const s60 = z.string().max(120).nullable();
const storedLvSchema = z.object({
  lvNo: s60, district: s60, municipality: s60, cadastralArea: s60,
  parcels: z.array(z.object({ register: z.enum(['C', 'E', '?']), number: z.string().max(40), areaM2: z.number().nonnegative().max(1e8).nullable(), kind: z.string().max(120) })).max(40),
  buildings: z.array(z.object({ supisne: z.string().max(40), parcel: z.string().max(40), description: z.string().max(200) })).max(20),
  units: z.array(z.object({ entrance: z.string().max(40).nullable(), floor: z.string().max(40).nullable(), number: z.string().max(40), commonShare: z.string().max(60).nullable() })).max(40),
  ownerShare: z.string().regex(/^\d{1,9}\/\d{1,9}$/).nullable().optional(),
  ownerCount: z.number().int().min(0).max(99).nullable().optional(),
  landLvNo: s60.optional(), buildingLvNo: s60.optional(),
  landShare: z.string().regex(/^\d{1,9}\/\d{1,9}$/).nullable().optional(),
  buildingShare: z.string().regex(/^\d{1,9}\/\d{1,9}$/).nullable().optional(),
  asOf: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  asOfByLv: z.array(z.object({ lvNo: z.string().max(40), asOf: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable() }).strict()).max(6).optional(),
  encumbrances: z.array(z.string().max(400)).max(12).optional(),
}).strict();

export const toStoredLv = (full: LvData, fullIndex?: number, propertyType?: string | null): StoredLv => {
  const { lv, ownerIndex } = fullIndex === undefined ? { lv: full, ownerIndex: undefined } : scopeLv(full, fullIndex);
  return storedLvOf(lv, ownerIndex, propertyType);
};

const storedLvOf = (lv: LvData, ownerIndex?: number, propertyType?: string | null): StoredLv => ({
  lvNo: primaryLvNo(lv, propertyType), district: lv.district, municipality: lv.municipality, cadastralArea: lv.cadastralArea,
  parcels: lv.parcels.slice(0, 40), buildings: lv.buildings.slice(0, 20), units: lv.units.slice(0, 40),
  ...(ownerIndex === undefined ? {} : { ownerShare: lv.owners[ownerIndex] ? ownerShareFor(lv, lv.owners[ownerIndex]!, propertyType) : null, ownerCount: lv.owners.length }),
  ...splitLvOf(lv, ownerIndex),
  asOf: lv.asOf ?? null,
  ...(lv.asOfByLv ? { asOfByLv: lv.asOfByLv.slice(0, 6) } : {}),
  // Rodné čísla veriteľov a pod. sa z textov ťarchy nikdy neukladajú.
  encumbrances: lv.encumbrances.slice(0, 12).map((e) => e.replace(/\b\d{6}\s*\/\s*\d{3,4}\b/g, '').replace(/\s{2,}/g, ' ').trim().slice(0, 400)).filter(Boolean),
});

/** Pozemok a stavba na rôznych LV: číslo LV a podiel klienta zvlášť (inak nič, dokumenty berú lvNo a ownerShare). */
function splitLvOf(lv: LvData, ownerIndex?: number): Partial<StoredLv> {
  const src = lv.sources;
  if (!src || src.length < 2) return {};
  const land = src.find((x) => x.parcels)?.lvNo ?? null;
  const bld = src.find((x) => x.buildings || x.units)?.lvNo ?? null;
  if (!land || !bld || land === bld) return {};
  const o = ownerIndex === undefined ? undefined : lv.owners[ownerIndex];
  const on = (no: string) => {
    const sh = (o?.shares ?? []).find((x) => x.lvNo === no)?.share ?? (o && !o.shares ? o.share : null);
    return sh && /^\d{1,9}\/\d{1,9}$/.test(sh) ? sh : null;
  };
  return { landLvNo: land, buildingLvNo: bld, ...(o ? { landShare: on(land), buildingShare: on(bld) } : {}) };
}

/** Overí JSON z formulára alebo z databázy. Neplatné alebo cudzie polia (napr. vlastníci) → null. */
export function parseStoredLv(input: unknown): StoredLv | null {
  let v = input;
  if (typeof v === 'string') {
    if (v.length > 16_000) return null;
    try { v = JSON.parse(v); } catch { return null; }
  }
  const r = storedLvSchema.safeParse(v);
  return r.success ? r.data : null;
}

/**
 * Typ podľa obsahu LV, ak ho maklér ešte nevybral: byt/NP → byt, stavba → dom, inak pozemok.
 * Bytový dom na LV bez vypísaných bytov (napr. byt zapísaný len v časti B alebo v poznámke) sa berie ako byt.
 */
export const suggestPropertyType = (lv: Pick<LvData, 'units' | 'buildings' | 'parcels'>): string | undefined => {
  if (lv.units.length) return 'byty';
  if (lv.buildings.some((b) => /bytov/i.test(b.description))) return 'byty';
  if (lv.buildings.length) return 'domy';
  return lv.parcels.length ? 'pozemky' : undefined;
};


/**
 * LV celého bytového domu: zúži údaje na byt vybraného klienta (jeho byt, jeho spoluvlastníci, ťarchy jeho a spoločné).
 * Inak by sa vlastníci ostatných bytov dostali do zmluvy ako spoluvlastníci a byt by sa bral prvý v zozname.
 * Ak LV nemá vlastníkov rozdelených po bytoch alebo je v ňom jeden byt, vráti údaje bezo zmeny.
 */
export function scopeLv(lv: LvData, ownerIndex: number): { lv: LvData; ownerIndex: number } {
  const chosen = lv.owners[ownerIndex];
  if (lv.units.length < 2 || !chosen?.unit) return { lv, ownerIndex };
  const owners = lv.owners.filter((o) => o.unit === chosen.unit);
  const mine = new Set(owners.map((o) => o.lvOrder).filter((n): n is number => n != null));
  const encumbrances = lv.encumbrances.filter((e) => {
    const m = e.match(/^Vlastník č\. (\d+):/);
    return !m || mine.has(Number(m[1]));
  });
  return {
    lv: { ...lv, owners, units: lv.units.filter((u) => unitKey(u) === chosen.unit), encumbrances },
    ownerIndex: owners.indexOf(chosen),
  };
}

// ───────── vlastníci uložení k náboru (migrácia 0033) ─────────

/** Vlastník z LV tak, ako sa ukladá k náboru: bez rodného čísla (to sa nikdy neukladá ani nezobrazuje). */
export interface StoredOwner {
  name: string;
  address: string | null;
  /** ISO rrrr-mm-dd. */
  birthDate: string | null;
  share: string | null;
  isClient: boolean;
}

/** Rodné priezvisko v zápise „Novák Ján, r. Novák, Klačno 1, …“ (nie je to súčasť adresy). */
const BIRTH_SURNAME = /^r\.\s*\S/i;

/**
 * Meno z LV je „Priezvisko Meno [r. Rodné]“; v zmluve sa píše „Meno Priezvisko“. Obráti sa len tvar z dvoch slov (priezvisko a meno); pri troch a viac slovách nie je poradie isté, ostane z LV (pozri `nameOrderUnsure`). Firmy, obce, štát a mená s číslicami sa nemenia. Časť „r. …“ ostáva na konci.
 */
export const nameOrderUnsure = (full: string): boolean => {
  const base = full.replace(/\s+r\.\s+.+$/, '').trim();
  return base.split(/\s+/).length > 2 && givenNameFirst(base) === base && !/\d|s\.\s?r\.\s?o|a\.\s?s\.|družstvo|fond|slovensk|obec|mesto|štát|republik|banka|nadácia|združenie|cirkev|farnosť/i.test(base);
};

export function givenNameFirst(full: string): string {
  const m = full.match(/^(.*?)(\s+r\.\s+.+)?$/);
  const base = (m?.[1] ?? full).trim();
  const tail = m?.[2] ?? '';
  const org = /\d|s\.\s?r\.\s?o|a\.\s?s\.|k\.\s?s\.|v\.\s?o\.\s?s|spol\.|[,;]|družstvo|fond|slovensk|obec|mesto|štát|republik|banka|nadácia|združenie|cirkev|farnosť|s\.\s?p\./i;
  const tokens = base.split(/\s+/);
  if (tokens.length !== 2 || org.test(base) || tokens.some((t) => /\.$/.test(t))) return full;
  return `${tokens.slice(1).join(' ')} ${tokens[0]}${tail}`;
}

const TITLE_TOKEN = /^(?:ing|mgr|bc|judr|mudr|phdr|rndr|paeddr|mvdr|mddr|doc|prof|dr|phd|csc|drsc|mba|mga|artd|arch|akad)\.?$/i;

/** Adresa trvalého pobytu z textu za menom vlastníka („Mgr., Hlavná 1, Ružomberok, PSČ 034 01, SR“). Tituly, štát a zvyšky hlavičky preč. */
export function ownerAddress(detail: string): string | null {
  const parts = stripBirthNumbers(detail)
    .split(',')
    .map((t) => t.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .filter((t) => !TITLE_TOKEN.test(t) && !/^(SR|Slovenská\s+republika|BSM)$/i.test(t) && !/^(Dátum|narodenia)/i.test(t) && !BIRTH_SURNAME.test(t))
    .map((t) => t.replace(/^PSČ\s*/i, ''));
  // „Ružomberok, 034 01“ → „034 01 Ružomberok“ (slovenský zápis adresy).
  const zipAt = parts.findIndex((t, i) => i > 0 && /^\d{3} ?\d{2}$/.test(t));
  if (zipAt > 0 && !/\d/.test(parts[zipAt - 1]!)) parts.splice(zipAt - 1, 2, `${parts[zipAt]!.replace(/^(\d{3}) ?(\d{2})$/, '$1 $2')} ${parts[zipAt - 1]}`);
  const a = parts.join(', ');
  return a ? a.slice(0, 300) : null;
}

const isoBirth = (v: string | null): string | null => {
  const m = (v ?? '').match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d || y < 1900 || dt.getTime() > Date.now()) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

/** Meno vlastníka tak, ako sa ukladá k náboru (poradie z LV: „Priezvisko Meno r. Rodné“). Rodné priezvisko z tvaru „Novák Ján, r. Novák, …“ sa pripojí k menu ako pri „Vzorová Mária r. Vzorová“. */
export function storedOwnerName(o: Pick<LvOwner, 'name' | 'detail'>): string {
  const birth = /\sr\.\s/.test(o.name) ? null : o.detail.split(',')[0]!.trim().match(/^r\.\s*(\S.*)$/i)?.[1];
  return birth ? `${o.name} r. ${birth}` : o.name;
}

/** Všetci vlastníci z LV na uloženie k náboru. `clientIndex` je vybraný klient (zmluvná strana). Najviac 12 vlastníkov. */
export function toStoredOwners(full: LvData, fullIndex: number, propertyType?: string | null): StoredOwner[] {
  const { lv, ownerIndex: clientIndex } = scopeLv(full, fullIndex);
  return lv.owners.slice(0, 12).map((o, i) => ({
    name: storedOwnerName(o).slice(0, 160),
    address: ownerAddress(o.detail),
    birthDate: isoBirth(o.birthDate),
    share: /^\d{1,9}\/\d{1,9}$/.test(ownerShareFor(lv, o, propertyType)) ? ownerShareFor(lv, o, propertyType) : null,
    isClient: i === clientIndex,
  }));
}

const storedOwnerSchema = z.array(z.object({
  name: z.string().min(1).max(160),
  address: z.string().max(300).nullable(),
  birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  share: z.string().regex(/^\d{1,9}\/\d{1,9}$/).nullable(),
  isClient: z.boolean(),
}).strict()).min(1).max(12);

/** Overí JSON vlastníkov z formulára. Neplatný tvar, cudzie polia alebo text podobný rodnému číslu → null. */
export function parseStoredOwners(input: unknown): StoredOwner[] | null {
  let v = input;
  if (typeof v === 'string') {
    if (v.length > 20_000) return null;
    try { v = JSON.parse(v); } catch { return null; }
  }
  const r = storedOwnerSchema.safeParse(v);
  if (!r.success) return null;
  if (r.data.filter((o) => o.isClient).length > 1) return null;
  const birthNo = /\d{6}\s*\/\s*\d{3,4}|(^|\D)\d{9,10}(\D|$)/;
  if (r.data.some((o) => birthNo.test(o.name) || birthNo.test(o.address ?? ''))) return null;
  return r.data;
}
