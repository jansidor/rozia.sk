/**
 * Rezervačná dohoda (expres alebo trojdohoda) a preberací protokol vyplnené z náboru a listu vlastníctva.
 *
 * Rovnaký princíp ako zmluva o sprostredkovaní (contract.ts): vezme sa Word šablóna z knižnice, v nej sa bodkované medzery a prázdne
 * bunky tabuliek nahradia známymi údajmi, text dokumentu sa nemení. Čo nevieme, ostane bodkované na ručné doplnenie.
 *
 * Z LV sa berie: číslo LV, okres a okresný úrad, obec, katastrálne územie, parcely (číslo, druh, výmera), stavba (súpisné číslo),
 * byt (číslo, vchod, poschodie, podiel na spoločných častiach) a podiel klienta. Vlastníci sa dopĺňajú len ak ich maklér uložil so súhlasom klienta (mandate_owners); rodné čísla nikdy
 * ; predávajúci je klient náboru (meno, adresa, kontakt). Kupujúci a stav ostanú prázdne.
 *
 * Funkcie sú čisté (bez siete a databázy), aby sa dali testovať.
 */

import { locativeSk } from './sk-locative';
import { companyLine } from './party-company';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import {
  type TextFix, roomsSk, OFFICE_ADDRESS, TemplateError, brokerValues, clearFilledHighlights, commonFixes, countSk, decode, encode, fillCell, fillParagraphXml, floorOf, formatNumber, norm, officeOf, paraText,
  polishParagraphs, replaceCellText, replaceInParagraph, titleCase,
  type ContractBroker,
} from './contract';
import { hasCityDistricts, signPlaceSk } from './sk-locative';
import { lvIsSplit, lvNoFor, nameOrderUnsure, type StoredLv } from './lv';

export type ReservationModel = 'express' | 'trojdohoda';
export type PropertyKind = 'byt' | 'dom' | 'pozemok' | 'stavba';

/** Typ náboru → druh šablóny rezervácie (komerčný priestor šablónu nemá). */
export function propertyKind(propertyType: string | null): PropertyKind | null {
  if (propertyType === 'byty') return 'byt';
  if (propertyType === 'domy' || propertyType === 'chaty') return 'dom';
  if (propertyType === 'pozemky') return 'pozemok';
  if (propertyType === 'stavby') return 'stavba';
  return null;
}

/** Kód šablóny v knižnici: trojdohoda-byt, express-dohoda-dom, … (expres dohoda stavbu nemá). */
export const reservationTemplateCode = (model: ReservationModel, kind: PropertyKind) => `${model === 'express' ? 'express-dohoda' : 'trojdohoda'}-${kind}`;
export const HANDOVER_CODE = 'preberaci-protokol-predaj';

export interface Party {
  name: string; address: string | null; phone: string | null; email: string | null;
  /** Dátum narodenia „d. m. rrrr“ a rodné priezvisko (z „r. Rodná“ v mene na LV). Rodné číslo sa nikdy nedopĺňa. */
  birthDate?: string | null; birthName?: string | null;
}

export interface ReservationData {
  model: ReservationModel;
  kind: PropertyKind;
  broker?: ContractBroker;
  /** Meno makléra, ktorý za sprostredkovateľa (fyzickú osobu) koná; ide do „zastúpená“. */
  brokerRep?: string | null;
  seller: Party;
  /** Ostatní spoluvlastníci (predávajúci); každý dostane vlastnú tabuľku. */
  coSellers?: Party[];
  lv: StoredLv | null;
  /** Počet izieb a poschodie z pracovného listu (doplnia sa, ak nie sú na LV). */
  ws?: { rooms: string | null; floor: string | null; street?: string | null; number?: string | null; area?: number | null } | null;
  mandate: { lvNo: string | null; parcelNo: string | null; areaM2: number | null };
  price: number | null;
  deposit: number | null;
  /** Posledný deň na uzavretie kúpnej zmluvy, d. m. rrrr. */
  deadline: string | null;
  signPlace: string | null;
  signDate: string | null;
  /** Údaje z formulára (kľúče v doc-fields.ts): kupujúci, rodné čísla, rodinný stav, ťarchy, správca, notár. Rodné čísla sa len vložia do Wordu. */
  fields?: Record<string, string>;
}

interface PartyVals { name: string | null; birthName: string | null; birth: string | null; rc: string | null; address: string | null; marital: string | null; email: string | null; phone: string | null; company?: boolean }
/** Firma alebo SZČO ako strana: meno = opis firmy, adresa = sídlo, údaje o osobe „–“. Vráti null, ak strana nie je firma. */
const companyVals = (F: (k: string) => string | null, k: string, who?: { email: string | null; phone: string | null }): PartyVals | null => {
  const line = companyLine(F, k);
  if (!line) return null;
  return { name: line, birthName: '–', birth: '–', rc: '–', address: F(`${k}_seat`), marital: '–', company: true, email: F(`${k}_email`) ?? who?.email ?? null, phone: F(`${k}_phone`) ?? who?.phone ?? null };
};
const sellerVals = (who: Party, i: number, F: (k: string) => string | null): PartyVals => companyVals(F, `seller${i + 1}`, who) ?? ({
  name: who.name, birthName: who.birthName ?? null, birth: who.birthDate ?? null, rc: F(`seller${i + 1}_rc`), address: who.address, marital: F(`seller${i + 1}_marital`), email: who.email, phone: who.phone,
});
const buyerVals = (F: (k: string) => string | null, k = 'buyer'): PartyVals => companyVals(F, k) ?? ({
  name: F(`${k}_name`), birthName: F(`${k}_birth_name`), birth: F(`${k}_birth`), rc: F(`${k}_rc`), address: F(`${k}_address`), marital: F(`${k}_marital`), email: F(`${k}_email`), phone: F(`${k}_phone`),
});

export interface FillResult { xml: string; filled: string[]; warnings: string[] }

// ───────── čísla slovom ─────────

const ONES = ['nula', 'jeden', 'dva', 'tri', 'štyri', 'päť', 'šesť', 'sedem', 'osem', 'deväť', 'desať', 'jedenásť', 'dvanásť', 'trinásť', 'štrnásť', 'pätnásť', 'šestnásť', 'sedemnásť', 'osemnásť', 'devätnásť'];
const TENS = ['', '', 'dvadsať', 'tridsať', 'štyridsať', 'päťdesiat', 'šesťdesiat', 'sedemdesiat', 'osemdesiat', 'deväťdesiat'];
const HUNDREDS = ['', 'sto', 'dvesto', 'tristo', 'štyristo', 'päťsto', 'šesťsto', 'sedemsto', 'osemsto', 'deväťsto'];
const w999 = (n: number): string => {
  if (n < 20) return ONES[n]!;
  const rest = n % 100;
  const tail = rest === 0 ? '' : rest < 20 ? ONES[rest]! : TENS[Math.floor(rest / 10)]! + (rest % 10 ? ONES[rest % 10]! : '');
  return HUNDREDS[Math.floor(n / 100)]! + tail;
};

/** Celé číslo 1 až 999 999 999 slovom, tak ako sa píše v zmluvách: sto päťdesiattisíc, dvadsaťdvetisíc, dva milióny stotisíc. Desatinné a väčšie → null. */
export function eurWordsSk(n: number): string | null {
  if (!Number.isInteger(n) || n < 1 || n > 999_999_999) return null;
  const mil = Math.floor(n / 1_000_000), th = Math.floor((n % 1_000_000) / 1000), rest = n % 1000;
  const parts: string[] = [];
  if (mil) parts.push(mil === 1 ? 'milión' : `${w999(mil)} ${mil >= 2 && mil <= 4 ? 'milióny' : 'miliónov'}`);
  if (th) {
    let t = th === 1 ? 'tisíc' : `${w999(th)}tisíc`;
    // 2, 22, 102 … → „dvetisíc“, ale 12 → „dvanásťtisíc“
    if (th !== 1) t = t.replace(/(^|[^á])dvatisíc$/, '$1dvetisíc');
    parts.push(t);
  }
  if (rest) parts.push(w999(rest));
  return parts.join(' ');
}

// ───────── tabuľky ─────────

const TC_RE = /<w:tc(?:\s[^>]*)?>[\s\S]*?<\/w:tc>/g;
const TR_RE = /<w:tr(?:\s[^>]*)?>[\s\S]*?<\/w:tr>/g;
const label = (s: string) => norm(s.replace(/[ ]/g, ' ')).toLowerCase().replace(/\s*:\s*$/, '');

interface TCell { xml: string; start: number; end: number; text: string; col: number }

function readTable(tbl: string): TCell[][] {
  const rows: TCell[][] = [];
  for (const tr of tbl.matchAll(TR_RE)) {
    let col = 0;
    const cells: TCell[] = [];
    for (const tc of tr[0].matchAll(TC_RE)) {
      const start = tr.index! + tc.index!;
      cells.push({ xml: tc[0], start, end: start + tc[0].length, text: norm(paraText(tc[0])), col });
      col += Number(tc[0].match(/<w:gridSpan\s+w:val="(\d+)"/)?.[1] ?? 1);
    }
    rows.push(cells);
  }
  return rows;
}

/** Do bunky, v ktorej je už popis, pripojí hodnotu za popis (prvý odsek bunky). */
function appendToCell(cellXml: string, value: string): string {
  const rPr = cellXml.match(/<w:rPr>[\s\S]*?<\/w:rPr>/)?.[0] ?? '';
  const run = `<w:r>${rPr}<w:t xml:space="preserve"> ${encode(value)}</w:t></w:r>`;
  return cellXml.replace(/<\/w:p>/, `${run}</w:p>`);
}

/**
 * Vyplní tabuľku popis → hodnota. Hodnota je v bunke vpravo od popisu (ak je prázdna), inak v prázdnej bunke pod popisom
 * (stĺpcové tabuľky), inak sa pripojí za popis do tej istej bunky. Neprázdne bunky sa nikdy neprepisujú.
 */
function fillLabelTable(tbl: string, resolve: (lbl: string) => string | null | undefined, filled: string[]): string {
  const rows = readTable(tbl);
  const edits: { start: number; end: number; xml: string }[] = [];
  const used = new Set<TCell>();
  rows.forEach((row, r) => row.forEach((c, i) => {
    if (!c.text) return;
    const value = resolve(label(c.text));
    if (value == null || value.trim() === '') return;
    const rPr = c.xml.match(/<w:rPr>[\s\S]*?<\/w:rPr>/)?.[0] ?? '';
    const right = row[i + 1];
    const below = rows[r + 1]?.find((x) => x.col === c.col);
    const target = right && !right.text && !used.has(right) ? right : below && !below.text && !used.has(below) ? below : null;
    // Bunka pod popisom má len jednotku („m2“) alebo vzor registra („C“/“E“): prepíše sa celou hodnotou.
    const swap = !target && below && !used.has(below) && (/^m2$|^m²$/.test(below.text) || /^[„"“]?C[“"”]?\s*\/\s*[„"“]?E[“"”]?$|^[„"“]C[“"”]$/.test(below.text)) ? below : null;
    if (target) {
      used.add(target);
      edits.push({ start: target.start, end: target.end, xml: fillCell(target.xml, value.trim(), rPr) });
    } else if (swap) {
      used.add(swap);
      const v = /^m/.test(swap.text) ? `${value.trim()} m2` : value.trim();
      edits.push({ start: swap.start, end: swap.end, xml: replaceCellText(swap.xml, v, swap.xml.match(/<w:rPr>[\s\S]*?<\/w:rPr>/)?.[0] ?? rPr) });
    } else if (!/:\s*\S/.test(c.text)) {
      edits.push({ start: c.start, end: c.end, xml: appendToCell(c.xml, value.trim()) });
    } else return;
    filled.push(label(c.text));
  }));
  let out = tbl;
  for (const e of edits.sort((a, b) => b.start - a.start)) out = out.slice(0, e.start) + e.xml + out.slice(e.end);
  return out;
}

// ───────── odseky ─────────

/** Za popis (napr. „Predávajúci:“) vloží hodnotu, priamo do textu, v ktorom popis stojí. Ak popis v odseku nie je, odsek ostane. */
/** Pri firme sa predvyplnená hodnota za štítkom (napr. „Slovenská republika“) nahradí pomlčkou; šablóna sa nemení. */
export function dashAfterLabel(pXml: string, labelRe: RegExp): string {
  let seen = false;
  return pXml.replace(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g, (whole, raw: string) => {
    if (seen) return '<w:t></w:t>';
    const text = decode(raw);
    const m = text.match(labelRe);
    if (!m) return whole;
    seen = true;
    return `<w:t xml:space="preserve">${encode(`${text.slice(0, m.index! + m[0].length)} –`)}</w:t>`;
  });
}

export function appendAfterLabel(pXml: string, labelRe: RegExp, value: string): { xml: string; done: boolean } {
  let done = false;
  const xml = pXml.replace(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g, (whole, raw: string) => {
    if (done) return whole;
    const text = decode(raw);
    const m = text.match(labelRe);
    if (!m) return whole;
    done = true;
    const at = m.index! + m[0].length;
    return `<w:t xml:space="preserve">${encode(`${text.slice(0, at)} ${value} ${text.slice(at).trimStart()}`)}</w:t>`;
  });
  return { xml, done };
}

interface Para { xml: string; text: string }
const parasOf = (xml: string): Para[] => [...xml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)].map((m) => ({ xml: m[0], text: norm(paraText(m[0])) }));

function applyParas(xml: string, replace: Map<number, string>): string {
  if (!replace.size) return xml;
  let k = 0;
  return xml.replace(/<w:p[ >][\s\S]*?<\/w:p>/g, (m) => { const r = replace.get(k++); return r === undefined ? m : r; });
}

const sharePart = (v: string | null | undefined) => v ?? null;

/** Hlavný súpis z LV, ktorý sa používa vo všetkých dokumentoch. */
export function facts(lv: StoredLv | null, mandate: ReservationData['mandate']) {
  const unit = lv?.units[0] ?? null;
  const bld = lv?.buildings[0] ?? null;
  const underNo = bld?.parcel ?? mandate.parcelNo ?? null;
  const parcels = lv?.parcels ?? [];
  const under = parcels.find((p) => p.number === underNo) ?? null;
  const others = parcels.filter((p) => p.number !== underNo);
  return {
    lvNo: lv?.lvNo ?? mandate.lvNo ?? null,
    /** Pozemok a stavba na rôznych LV: číslo LV a podiel zvlášť (inak sú všade rovnaké ako lvNo a share). */
    split: lvIsSplit(lv),
    lvLand: lv?.landLvNo ?? lv?.lvNo ?? mandate.lvNo ?? null,
    lvBuilding: lv?.buildingLvNo ?? lv?.lvNo ?? mandate.lvNo ?? null,
    shareLand: lv?.landShare ?? lv?.ownerShare ?? null,
    shareBuilding: lv?.buildingShare ?? lv?.ownerShare ?? null,
    ku: lv?.cadastralArea ?? null,
    district: lv?.district ?? null,
    office: officeOf(lv?.district ?? null),
    muni: titleCase(lv?.municipality ?? null),
    unit, bld, underNo, under, others, parcels,
    share: lv?.ownerShare ?? null,
    owners: lv?.ownerCount ?? null,
  };
}

const area = (n: number | null | undefined) => (n == null ? null : formatNumber(n));


const OWNERSHIP = /(je[ \u00a0]+)?vlastníkom[ \u00a0]*\/[ \u00a0]*podielovým spoluvlastníkom, každý v[ \u00a0]*podiele ½[ \u00a0]*\//;

/**
 * Veta „Budúci predávajúci je vlastníkom /podielovým spoluvlastníkom, každý v podiele ½/“: podľa LV sa nehodiaca časť vyhodí.
 * Jediný vlastník (podiel 1/1) → „je vlastníkom“; rovnaké podiely (1/2 pri dvoch, 1/3 pri troch…) → „sú podielovými spoluvlastníkmi,
 * každý v podiele 1/2,“. Iný prípad (rôzne podiely alebo neznámy počet vlastníkov) sa nechá na ručnú úpravu. Vráti true, ak sa veta upravila.
 */
export function resolveOwnership(pXml: string, owners: number | null, share: string | null): { xml: string; done: boolean } {
  let single: boolean | null = null;
  if (owners === 1 && (share == null || share === '1/1')) single = true;
  else if (owners != null && owners > 1 && share === `1/${owners}`) single = false;
  if (single == null) return { xml: pXml, done: false };
  const r = replaceInParagraph(pXml, OWNERSHIP, (m) => (single
    ? `${m[1] ? 'je ' : ''}vlastníkom`
    : `${m[1] ? 'sú ' : ''}podielovými spoluvlastníkmi, každý v podiele ${share},`));
  return { xml: r.xml, done: r.count > 0 };
}

// ───────── rezervačná dohoda ─────────

export function fillReservationXml(xml: string, d: ReservationData): FillResult {
  const filled: string[] = [];
  const warnings: string[] = [];
  const F = (k: string) => (d.fields?.[k] ?? '').trim() || null;
  const f = facts(d.lv, d.mandate);
  const money = (n: number | null) => (n != null && n > 0 ? formatNumber(n) : null);
  const words = (n: number | null) => (n != null && n > 0 ? eurWordsSk(n) : null);
  const second = d.price != null && d.deposit != null && d.price > d.deposit ? d.price - d.deposit : null;
  if (!d.lv) warnings.push('K náboru nie je uložený LV. Opis nehnuteľnosti, LV, parcely a katastrálne územie doplňte ručne.');
  if (d.price == null) warnings.push('V nábore nie je cena. Kúpnu cenu doplňte ručne.');
  if (d.price != null && d.deposit != null && d.deposit > 0 && d.deposit >= d.price) warnings.push('Záloha je rovnaká alebo vyššia než kúpna cena. Skontrolujte sumy, druhá časť ceny sa nedoplnila.');
  if ((d.price != null && d.price > 0 && !Number.isInteger(d.price)) || (d.deposit != null && d.deposit > 0 && !Number.isInteger(d.deposit))) warnings.push('Cena alebo záloha nie je celé číslo v eurách, preto sa suma slovom nedoplnila. Doplňte ju ručne.');
  if (d.lv && (d.kind === 'dom' || d.kind === 'stavba') && f.parcels.length === 0) warnings.push('Pozemok pod stavbou nie je na LV evidovaný: uvedie sa len číslo parcely, druh a výmeru doplňte ručne.');
  if (f.owners != null && f.owners > 1) {
    const n = countSk(f.owners, 'vlastník', 'vlastníci', 'vlastníkov');
    warnings.push((d.coSellers?.length ?? 0) >= f.owners - 1
      ? (d.model === 'trojdohoda'
        ? `Na LV ${n}, každý je v dohode uvedený ako budúci predávajúci (údaje z LV). Doplňte rodinný stav a skontrolujte údaje.`
        : `Na LV ${n}, každý má v dohode vlastnú tabuľku predávajúceho (údaje z LV).${F('seller2_relation') ? '' : ' Zaškrtnite ich vzťah (manžel/ka, spoluvlastník).'}`)
      : `Na LV ${n}. Do dohody doplňte ostatných spoluvlastníkov${d.model === 'express' ? ' a zaškrtnite ich vzťah' : ''}.`);
  }
  if (d.lv && !F('encumbrances')) warnings.push('Ťarchy (časť C listu vlastníctva) doplňte ručne do riadku „ŤARCHY“. Ak žiadne nie sú, napíšte „bez tiarch“.');
  const muni = f.muni;
  const signPlace = signPlaceSk(d.signPlace, [muni, d.broker?.city]);
  for (const c of d.coSellers ?? []) if (nameOrderUnsure(c.name)) { const n = c.name; warnings.push(`Meno spoluvlastníka „${n}“ má viac než dve slová, poradie priezviska a mena z LV nie je isté, ostalo ako na LV. Skontrolujte ho.`); }
  if (d.signPlace && !signPlace) warnings.push(`Miesto podpisu „${d.signPlace}“ sme nevedeli dať do 6. pádu („V … dňa“). Doplňte ho ručne.`);
  if (!d.seller.birthDate) warnings.push('Dátum narodenia predávajúceho nie je v nábore. Doplňte ho ručne spolu s rodným číslom (rodné číslo sa neukladá).');
  else if (!F('seller1_rc')) warnings.push('Rodné číslo predávajúceho doplňte ručne (do systému sa neukladá).');
  if (!F('buyer_name') && !F('buyer_company')) warnings.push('Údaje kupujúceho doplňte ručne.');
  let ownershipDone = false;
  let areaFromCard = false;

  // 1. tabuľky: predávajúci, kupujúci, nehnuteľnosť
  let party = null as 'seller' | 'buyer' | null;
  let sellerDone = false;
  let buyerDone = false;
  let parcelTable = 0;
  // Byt: parcela pod domom; ak nie je na LV evidovaná, aspoň jej číslo zo stavby (druh a výmeru doplní maklér).
  const underSlot = f.under ?? (f.underNo ? { register: '?' as const, number: f.underNo, areaM2: null, kind: '' } : null);
  // Dom a stavba: pozemok pod stavbou je samostatná nehnuteľnosť a prevádza sa tiež, preto ide do prvého bloku „Pozemku“ (ak je na LV).
  const parcelSlots = d.kind === 'pozemok' ? f.parcels : d.kind === 'byt' ? (underSlot ? [underSlot] : []) : [...(f.under ? [f.under] : []), ...f.others];
  const DROP = '\u0000DROP\u0000';
  let dropped = 0;
  // Expres dohoda: bloky „Pozemku“ sú v šablóne len dva. Pre každú ďalšiu parcelu z LV sa posledný blok (s úvodným „ako aj“) skopíruje.
  if (d.model === 'express' && d.kind !== 'byt') xml = expandParcelBlocks(xml, parcelSlots.length);
  let out = xml.replace(/<w:tbl>[\s\S]*?<\/w:tbl>/g, (tbl) => {
    const head = label(readTable(tbl)[0]?.[0]?.text ?? '');
    if (head.startsWith('budúci predávajúci')) party = 'seller';
    else if (head.startsWith('budúci kupujúci')) party = 'buyer';
    const isParcel = head.startsWith('pozemku') || head.startsWith('spoluvlastníckeho podielu na p');
    const pidx = isParcel ? parcelTable++ : -1;
    const parcel = pidx >= 0 ? parcelSlots[pidx] ?? null : null;
    // Blok pozemku, na ktorý LV nemá parcelu (dom, pozemok), by ostal prázdny: vynechá sa aj s úvodným „ako aj“. Bez LV ostane na ručné doplnenie.
    if (isParcel && !parcel && d.lv && d.kind !== 'byt') { dropped++; return DROP; }
    const isParty = readTable(tbl).some((r) => r.some((c) => label(c.text) === 'meno a priezvisko'));
    if (isParty) {
      if (party !== 'seller' && party !== 'buyer') return tbl;
      const fillParty = (t: string, who: PartyVals) => {
        const contact = [who.phone, who.email].filter(Boolean).join(' / ');
        return fillLabelTable(t, (l) => (
          l === 'meno a priezvisko' ? who.name
            : l === 'rodné priezvisko' ? who.birthName
            : l === 'dátum narodenia' ? who.birth
            : l.startsWith('dátum nar.') ? [who.birth, who.rc].filter(Boolean).join(' / ')
            : l === 'rodné číslo' ? who.rc
            : l === 'trvalý pobyt' ? who.address
            : l === 'stav' || l === 'rodinný stav' ? who.marital
            : l === 'mobil / mail' ? contact
            : l === 'e-mail' ? who.email
            : null), filled);
      };
      if (party === 'buyer') {
        if (buyerDone) return tbl;
        buyerDone = true;
        // Druhý kupujúci (manželia, spoluvlastníci): vlastná kópia tabuľky, oddelená prázdnym odsekom.
        return fillParty(tbl, buyerVals(F)) + (F('buyer2_name') || F('buyer2_company') ? `<w:p/>${fillParty(tbl, buyerVals(F, 'buyer2'))}` : '');
      }
      if (sellerDone) return tbl;
      sellerDone = true;
      // Spoluvlastníci: každý má vlastnú kópiu tabuľky predávajúceho (oddelenú prázdnym odsekom, inak by sa tabuľky v Worde zlúčili).
      const extra = (d.coSellers ?? []).map((c, ci) => `<w:p/>${fillParty(tbl, sellerVals(c, ci + 1, F))}`).join('');
      // Vzťah spoluvlastníkov: v tabuľke prvého predávajúceho sa zaškrtne vybraná možnosť (poradie políčok: manžel/ka, exmanžel/ka, spoluvlastník).
      const rel = ['manžel/ka', 'exmanžel/ka', 'spoluvlastník'].indexOf(F('seller2_relation') ?? '');
      let first = fillParty(tbl, sellerVals(d.seller, 0, F));
      if (rel >= 0 && /exmanžel/.test(first)) {
        let n = -1;
        first = first.replace(/<w:checkBox>[\s\S]*?<\/w:checkBox>/g, (m) => (++n === rel ? m.replace(/<w:default w:val="0"\/>/, '<w:default w:val="1"/>') : m));
        filled.push('vzťah spoluvlastníka');
      }
      return first + extra;
    }
    return fillLabelTable(tbl, (l) => {
      if (isParcel) {
        if (!parcel) return null;
        if (l === 'katastrálne územie') return f.ku;
        if (l === 'lv číslo') return f.lvLand;
        if (l.startsWith('s parcelným')) return parcel.number;
        if (l === 'druh pozemku') return parcel.kind ? parcel.kind.toLowerCase() : null;
        if (l === 'o výmere') return area(parcel.areaM2) && `${area(parcel.areaM2)}${tbl.includes('>m2<') ? '' : ' m2'}`;
        if (l === 'v podiele') return d.kind === 'byt' ? sharePart(f.unit?.commonShare) : f.shareLand;
        if (l === 'parcela registra') return parcel.register === 'C' || parcel.register === 'E' ? `„${parcel.register}“` : null;
        return null;
      }
      if (l === 'o výmere bytu' && (d.mandate.areaM2 ?? d.ws?.area) != null) { areaFromCard = true; return `${formatNumber((d.mandate.areaM2 ?? d.ws?.area)!)} m2`; }
      if (l === 'v mestskej časti') return d.lv && muni && !hasCityDistricts(muni) ? '–' : F('p_city_part');
      if (l.startsWith('nachádzajúci sa na')) { const fl = floorOf(f.unit?.floor ?? null) ?? floorOf(d.ws?.floor ?? null); return fl === 'prízemie' ? 'prízemí' : fl && /^\d+\.$/.test(fl) ? `${fl} poschodí` : fl; }
      if (l.startsWith('bytu číslo')) return f.unit?.number ?? null;
      if (l.startsWith('v bytovom dome so súp')) return f.bld?.supisne ?? null;
      if (l === 'na ulici') return [d.ws?.street, d.ws?.number].filter(Boolean).join(' ') || null;
      if (l.startsWith('postavený na pozemku') || l.startsWith('postavená na pozemku')) return f.underNo;
      if (l.startsWith('vo vchode číslo')) return f.unit?.entrance ?? null;
      if (l === 'v meste/obci' || l === 'v obci') return f.muni;
      if (l === 'v okrese') return f.district;
      if (l.startsWith('správa bytového domu')) return F('manager_name');
      if (l === 'v katastrálnom území' || l === 'katastrálne územie') return f.ku;
      if (l === 'lv číslo') return f.lvBuilding;
      if (l.startsWith('veľkosť vlastníckeho podielu na byte')) return f.shareBuilding;
      if (l.startsWith('veľkosť spoluvlastníckeho podielu na spoločných')) return f.unit?.commonShare ?? null;
      if (l.startsWith('so súpisným')) return f.bld?.supisne ?? null;
      if (l === 'v podiele') return f.shareBuilding;
      return null;
    }, filled);
  });
  if (out.includes(DROP)) {
    // Spolu s prázdnym blokom odíde aj odsek „ako aj“ tesne pred ním (inak by ostal visieť).
    for (let at = out.indexOf(DROP); at >= 0; at = out.indexOf(DROP)) {
      let head = out.slice(0, at);
      let cut = at;
      // Medzi „ako aj“ a blokom môžu byť prázdne odseky: preskočia sa.
      for (let n = 0; n < 4; n++) {
        const ps = Math.max(head.lastIndexOf('<w:p>'), head.lastIndexOf('<w:p '), head.lastIndexOf('<w:p/>'));
        const prev = ps >= 0 ? head.slice(ps) : '';
        if (!/^<w:p(?:[ >\/])/.test(prev) || !/(<\/w:p>|<w:p\/>)\s*$/.test(prev)) break;
        const t = norm(paraText(prev)).toLowerCase();
        if (t === 'ako aj') { cut = ps; break; }
        if (t !== '') break;
        head = head.slice(0, ps);
      }
      out = out.slice(0, cut) + out.slice(at + DROP.length);
    }
    warnings.push((d.kind === 'dom' || d.kind === 'stavba') && parcelSlots.length === 0
      ? `Na LV nie je evidovaný pozemok pod stavbou ani ďalšie parcely, preto sme prázdne bloky „Pozemku“ z dohody vynechali. Ak je pozemok na inom LV, doplňte ho ručne (${dropped} ${dropped === 1 ? 'blok' : 'bloky'}).`
      : `Na LV je menej parciel, než má šablóna miesta, preto sme ${dropped === 1 ? 'nevyužitý blok „Pozemku“ vynechali' : 'nevyužité bloky „Pozemku“ vynechali'}.`);
  }
  if (d.kind !== 'byt' && d.model === 'express' && parcelSlots.length > parcelTable) warnings.push(`Na LV ${countSk(parcelSlots.length, 'parcela', 'parcely', 'parciel')}, dohoda má bloky „Pozemku“ len pre ${parcelTable}. Ostatné doplňte ručne.`);
  if (areaFromCard) warnings.push('Výmera bytu je z karty náboru alebo pracovného listu (LV ju neuvádza). Overte ju podľa nadobúdacieho dokladu.');
  if (d.kind === 'byt' && f.parcels.length > 1) warnings.push('Na LV je viac parciel. Skontrolujte parcelu pod bytovým domom.');

  // 2. odseky
  out = applyTrojdohodaParty(out, d, filled);
  const paras = parasOf(out);
  const replace = new Map<number, string>();
  const fill = (i: number, values: (string | null | undefined)[], lbl: string, re?: RegExp) => {
    const r = fillParagraphXml(replace.get(i) ?? paras[i]!.xml, values, re);
    if (r.count) { replace.set(i, r.xml); filled.push(lbl); }
  };
  const bv = d.broker ? brokerValues(d.broker) : null;
  const usedParcel = new Set<string>();
  const parcelParas: number[] = [];
  let pozemokExtra: number | null = null;
  let shareUnknown = false;
  let secondOptions = 0;
  // Pozemok pod stavbou patrí do odseku „Zastavané plochy“ (len pri dome a stavbe); ostatné odseky berú ostatné parcely.
  const pickParcel = (re: RegExp, underBuilding = false) => {
    const p = f.parcels.find((x) => !usedParcel.has(x.number) && (underBuilding ? x.number === f.underNo : x.number !== f.underNo) && re.test(x.kind.toLowerCase()));
    if (p) usedParcel.add(p.number);
    return p ?? null;
  };

  paras.forEach((p, i) => {
    const t = p.text;
    if (/^ŤARCHY\s*:/.test(t)) {
      const enc = F('encumbrances');
      if (enc) { const x = appendAfterLabel(p.xml, /^ŤARCHY\s*:/, enc); if (x.done) { replace.set(i, x.xml); filled.push('ťarchy'); } }
    } else if (/notárskej úschovy notára\s*:/.test(t)) {
      fill(i, [F('notary_name')], 'notár (úschova)');
    } else if (/^Sprostredkovateľ\s*:/.test(t)) {
      if (!bv) return;
      if (bv.name) fill(i, [bv.name], 'sprostredkovateľ: meno', /XYZ,\s*s\.r\.o\./g);
      const rep = d.broker!.legalForm === 'fo' ? d.brokerRep ?? null : bv.rep;
      fill(i, [bv.seat, null, null, bv.ico, rep, bv.iban, bv.email, bv.phone], 'sprostredkovateľ: údaje');
      // Šablóna je písaná pre s.r.o. („zastúpená“). Fyzickú osobu (Ján Sidor) zastupuje maklér: „zastúpený“.
      let x = replace.get(i) ?? paras[i]!.xml;
      if (d.broker!.legalForm === 'fo') x = replaceInParagraph(x, /zastúpená/, () => 'zastúpený').xml;
      // Adresa kancelárie: vzor „…(ak je iná ako sídlo)…“ sa nahradí adresou prevádzky.
      x = replaceInParagraph(x, /(?<=adresa kancelárie:)[ \u00a0]*[.…]*\(ak je iná ako sídlo\)[.…]*[ \u00a0]*(?=,)/, () => ` ${OFFICE_ADDRESS}`).xml;
      replace.set(i, x);
      if (!bv.seat || !bv.ico || !bv.iban) warnings.push('V hlavičke chýbajú údaje sprostredkovateľa (sídlo, IČO alebo IBAN). Doplňte ich v Financie → Faktúry (vystavovateľ) alebo ručne.');
    } else if (/^Budúci predávajúci je vlastníkom/.test(t)) {
      const lvText = lvNoFor(d.lv, d.kind) ?? f.lvNo;
      const lvPara = d.kind === 'byt'
        ? [lvText, f.ku, f.office]
        : d.model === 'express'
          ? [f.office, f.district, f.muni, null]
          : [lvText, f.office, f.district, f.muni, null, f.ku];
      fill(i, lvPara, 'LV, okres, obec, k. ú.');
      // Pri dome a pozemku na dvoch LV sú podiely rôzne: veta o podiele sa nechá na ručnú úpravu (s upozornením nižšie).
      const own = resolveOwnership(replace.get(i) ?? paras[i]!.xml, f.owners, f.split && d.kind !== 'byt' ? null : f.share);
      if (own.done) { replace.set(i, own.xml); ownershipDone = true; filled.push('podiel predávajúceho'); }
    } else if (/^\d+\s+izieb.*pivnic/i.test(t)) {
      // Vzorový text šablóny („2 izieb, kúpeľne, …“) nie je z LV a môže byť nesprávny: nahradí sa bodkami.
      let first = true;
      replace.set(i, paras[i]!.xml.replace(/(<w:t(?:\s[^>]*)?>)([^<]*)(<\/w:t>)/g, (_m, a: string, _b: string, c: string) => {
        const flat = F('flat_desc');
        const v = first ? (flat ?? (d.ws?.rooms ? `${roomsSk(d.ws.rooms)}, ................................` : '................................................')) : '';
        first = false;
        return `${a.replace(/>$/, ' xml:space="preserve">').replace(/ xml:space="preserve" xml:space="preserve"/, ' xml:space="preserve"')}${v}${c}`;
      }));
      if (!F('flat_desc')) warnings.push(d.ws?.rooms ? 'Opis bytu („byt pozostáva z“): doplnený počet izieb z pracovného listu, zvyšok (kúpeľňa, pivnica…) doplňte ručne. Vzorový text šablóny sme odstránili.' : 'Opis bytu („byt pozostáva z“) doplňte ručne, na LV nie je. Vzorový text šablóny sme odstránili.');
    } else if (/^spoluvlastníckeho podielu na pozemku.*LV č\./.test(t)) {
      fill(i, [f.lvLand, f.ku], 'LV a k. ú. pozemku');
    } else if (/^(rodinného domu – )?stavby so súpisným č\./.test(t)) {
      const street = [d.ws?.street, d.ws?.number].filter(Boolean).join(' ') || null;
      const loc = locativeSk(f.muni);
      if (loc) warnings.push(`Obec v 6. páde („v ${loc}“) je automatický návrh, skontrolujte tvar.`);
      fill(i, [f.bld?.supisne ?? null, street, loc, f.underNo], 'stavba');
    } else if (/^pozemku s par\. č\./.test(t)) {
      if (d.kind === 'pozemok' && f.parcels.length > 1 && pozemokExtra === null) pozemokExtra = i;
      const zast = !/záhrad/i.test(t);
      const p = d.kind === 'pozemok' ? pickParcel(/./) : pickParcel(zast ? /zastavan/ : /záhrad/, zast && (d.kind === 'dom' || d.kind === 'stavba'));
      if (!p && zast && f.underNo && d.kind !== 'pozemok' && (d.kind === 'dom' || d.kind === 'stavba')) {
        // Pozemok pod stavbou nie je na tomto LV: číslo parcely je známe zo stavby, výmeru a druh doplní maklér.
        fill(i, [f.underNo, null], 'pozemok');
      }
      if (!p && d.lv && !(zast && f.underNo && (d.kind === 'dom' || d.kind === 'stavba'))) {
        // LV je uložený a parcela pre tento riadok nie je: riadok sa vynechá (inak by ostal prázdny vzor).
        replace.set(i, '');
        parcelParas.push(i);
        return;
      }
      parcelParas.push(i);
      if (p) {
        fill(i, [p.number, area(p.areaM2)], 'pozemok');
        // Druh pozemku v šablóne („Zastavané plochy a nádvoria“, „Záhrady“) sa prepíše skutočným z LV, malým písmenom.
        if (p.kind) {
          const r = replaceInParagraph(replace.get(i) ?? paras[i]!.xml, /(?<=druh pozemku – )[^,]+/, () => p.kind.toLowerCase());
          if (r.count) replace.set(i, r.xml);
        }
        // Register parcely je na LV známy: „C“ / „E“ → len ten správny.
        const cur = replace.get(i) ?? paras[i]!.xml;
        if (p.register !== '?') replace.set(i, cur.replace(/„C“(\s*)\/(\s*)„E“/, `„${p.register}“`));
      }
    } else if (/najneskôr do \.{3,}/.test(t) && /kúpnu? zmluvu|zmluvu o prevode/.test(t)) {
      // Posledný deň lehoty = deň podpisu u notára: dátum, notár, ulica a mesto (pole formulára), inak ostanú bodky.
      if (d.deadline) fill(i, [d.deadline, d.deadline, F('sign_notary'), F('sign_notary_street'), F('sign_notary_city')], 'lehota na kúpnu zmluvu');
      // Kupujúci: „do svojho vlastníctva /podielového spoluvlastníctva, každý v podiele ½/“ podľa podielu z formulára; jeden kupujúci bez zadaného podielu = do svojho vlastníctva.
      const oneBuyer = (F('buyer_name') || F('buyer_company')) && !(F('buyer2_name') || F('buyer2_company'));
      const bs = F('buyer_share') ?? (oneBuyer ? '1/1' : null);
      if (bs && /do svojho vlastníctva[ \u00a0]*\/[ \u00a0]*podielového/.test(t)) {
        const single = /^1\/1$/.test(bs.replace(/\s/g, ''));
        const r = replaceInParagraph(replace.get(i) ?? paras[i]!.xml, /do svojho vlastníctva[ \u00a0]*\/[ \u00a0]*podielového spoluvlastníctva, každý v[ \u00a0]*podiele ½[ \u00a0]*\//, () => (single ? 'do svojho vlastníctva' : `do podielového spoluvlastníctva, každý v podiele ${bs}`));
        if (r.count) { replace.set(i, r.xml); filled.push('podiel kupujúceho'); }
      }
    } else if (/celková (a konečná )?kúpna cena za nehnuteľnosti je/i.test(t)) {
      fill(i, [money(d.price), words(d.price)], 'kúpna cena');
    } else if (/^prvú časť kúpnej ceny vo výške/i.test(t)) {
      const iban = bv?.iban ?? null;
      // „(slovom: …… )“ bez „eur“ v šablóne: mena sa doplní k slovám.
      const w = words(d.deposit);
      const wEur = w && /\(slovom:[ \u00a0]*[.…]{3,}[ \u00a0]*\)/.test(t) ? `${w} eur` : w;
      fill(i, d.model === 'express' ? [money(d.deposit), iban] : [money(d.deposit), wEur, iban], 'záloha');
    } else if (/^druhú časť (dohodnutej )?kúpnej ceny uhradí/i.test(t)) {
      secondOptions++;
    } else if (/^druhú časť kúpnej ceny vo výške/i.test(t)) {
      fill(i, [money(second)], 'druhá časť ceny');
    } else if (/^V \.{3,}.*dňa/.test(t)) {
      fill(i, [signPlace, d.signDate], 'miesto a dátum podpisu');
    }
    // Podiel predávajúceho pri stavbe a pozemkoch: šablóna má „v podiele 1/1, t.j. vcelku“, pri spoluvlastníctve sa prepíše podielom z LV.
    if (d.model === 'trojdohoda' && /v[ \u00a0]podiele[ \u00a0]1\/1,[ \u00a0]t\.[ \u00a0]?j\.[ \u00a0]vcelku/.test(t) && (/^pozemku s par/.test(t) || /stavby so súpisným/.test(t))) {
      const sh = /^pozemku s par/.test(t) ? f.shareLand : f.shareBuilding;
      if (sh && sh !== '1/1') {
        const r = replaceInParagraph(replace.get(i) ?? paras[i]!.xml, /v[ \u00a0]podiele[ \u00a0]1\/1,[ \u00a0]t\.[ \u00a0]?j\.[ \u00a0]vcelku/, () => `v podiele ${sh}`);
        if (r.count && replace.get(i) !== '') { replace.set(i, r.xml); filled.push('podiel predávajúceho'); }
      } else if (!sh && d.lv) shareUnknown = true;
    }
  });
  // Posledný ponechaný riadok pozemku končí bodkou, ostatné čiarkou (po vynechaní riadkov).
  const kept = parcelParas.filter((i) => replace.get(i) !== '');
  if (kept.length && kept.length < parcelParas.length) {
    const last = kept[kept.length - 1]!;
    const r = replaceInParagraph(replace.get(last) ?? paras[last]!.xml, /,(?=[ \u00a0\t]*$)/, () => '.');
    if (r.count) replace.set(last, r.xml);
  }
  // Pozemok s viac parcelami, než má trojdohoda riadkov: posledný riadok sa skopíruje pre každú ďalšiu parcelu.
  const houseAnchor = (d.kind === 'dom' || d.kind === 'stavba') && parcelParas.length ? parcelParas[0]! : null;
  if ((pozemokExtra !== null || houseAnchor !== null) && d.model === 'trojdohoda') {
    const rest = f.parcels.filter((x) => !usedParcel.has(x.number));
    const lastIdx = kept[kept.length - 1] ?? pozemokExtra ?? houseAnchor!;
    if (rest.length) {
      let add = '';
      const tpl = paras[lastIdx]!.xml.replace(/ w14:(paraId|textId)="[^"]*"/g, '');
      rest.forEach((x, k) => {
        let c = fillParagraphXml(tpl, [x.number, area(x.areaM2)]).xml;
        if (x.kind) c = replaceInParagraph(c, /(?<=druh pozemku – )[^,]+/, () => x.kind.toLowerCase()).xml;
        if (x.register !== '?') c = c.replace(/„C“(\s*)\/(\s*)„E“/, `„${x.register}“`);
        if (f.shareLand && f.shareLand !== '1/1') c = replaceInParagraph(c, /v[ \u00a0]podiele[ \u00a0]1\/1,[ \u00a0]t\.[ \u00a0]?j\.[ \u00a0]vcelku/, () => `v podiele ${f.shareLand}`).xml;
        c = replaceInParagraph(c, /[,.](?=[ \u00a0\t]*$)/, () => (k === rest.length - 1 ? '.' : ',')).xml;
        add += c;
        usedParcel.add(x.number);
      });
      const cur = replace.get(lastIdx) ?? paras[lastIdx]!.xml;
      replace.set(lastIdx, replaceInParagraph(cur, /\.(?=[ \u00a0\t]*$)/, () => ',').xml + add);
      filled.push('ďalšie parcely');
    }
  }
  if (f.split && d.kind !== 'byt') warnings.push(`Dom a pozemok sú na dvoch LV (stavba na LV č. ${f.lvBuilding}, pozemok na LV č. ${f.lvLand}). Číslo LV a podiel sú doplnené zvlášť pre stavbu a pre pozemok; vetu o podiele v článku I („podielovým spoluvlastníkom“) skontrolujte ručne.`);
  if (shareUnknown) warnings.push('Podiel predávajúceho nie je na LV jednoznačný: pri stavbe a pozemkoch skontrolujte „v podiele 1/1, t.j. vcelku“.');
  if (secondOptions > 1) warnings.push('Pri druhej časti kúpnej ceny ponechajte len jeden spôsob úhrady (pri podpise, hypotéka, vinkulácia, notárska úschova), ostatné vymažte.');
  out = applyParas(out, replace);
  const cityPartFix: TextFix[] = F('p_city_part') ? [[/(m\.[ \u00a0]?č\.[ \u00a0]*)[.…]{3,}/, (m) => `${m[1]}${F('p_city_part')}`]] : [];
  out = polishParagraphs(out, [...commonFixes(d.lv ? muni : null), ...cityPartFix]).xml;
  if (d.lv && hasCityDistricts(muni) && !F('p_city_part')) warnings.push('Nehnuteľnosť je v meste s mestskými časťami: doplňte mestskú časť.');
  if (d.kind !== 'byt' && !ownershipDone && !f.split) warnings.push(f.owners != null && f.owners > 1 ? 'Podiely spoluvlastníkov sú rôzne alebo neznáme: vetu o podiele v článku I („podielovým spoluvlastníkom, každý v podiele ½“) upravte ručne.' : 'Počet vlastníkov nie je v nábore: ak je predávajúci jediný vlastník, v článku I prečiarknite text o podielovom spoluvlastníctve (v podiele ½).');
  if (d.model === 'trojdohoda' && d.kind !== 'byt') {
    const left = f.parcels.filter((p) => p.number !== f.underNo && !usedParcel.has(p.number));
    if (left.length && d.kind !== 'dom' && d.kind !== 'stavba' ? f.parcels.some((p) => !usedParcel.has(p.number)) : left.length) {
      warnings.push('Niektoré parcely z LV sa do šablóny nezmestili (šablóna má riadok len pre zastavané plochy a záhrady). Doplňte ich ručne.');
    }
  }
  return { xml: out, filled: [...new Set(filled)], warnings };
}

/** Blok „Pozemku“ expres dohody (tabuľka parcely) rozpozná podľa hlavičky. */
const isParcelTable = (tbl: string) => {
  const head = norm(readTable(tbl)[0]?.[0]?.text ?? '').toLowerCase();
  return head.startsWith('pozemku') || head.startsWith('spoluvlastníckeho podielu na p');
};
/** Skopíruje posledný blok „Pozemku“ (odseky od predchádzajúceho bloku vrátane „ako aj“ a tabuľka) tak, aby bolo blokov aspoň `needed`. */
export function expandParcelBlocks(xml: string, needed: number): string {
  const tbls = [...xml.matchAll(/<w:tbl>[\s\S]*?<\/w:tbl>/g)].filter((m) => isParcelTable(m[0]));
  if (tbls.length < 2 || needed <= tbls.length) return xml;
  const prev = tbls[tbls.length - 2]!, last = tbls[tbls.length - 1]!;
  const seg = xml.slice(prev.index! + prev[0].length, last.index! + last[0].length).replace(/ w14:(paraId|textId)="[^"]*"/g, '');
  const at = last.index! + last[0].length;
  return xml.slice(0, at) + seg.repeat(needed - tbls.length) + xml.slice(at);
}

/**
 * Trojdohoda nemá tabuľky: popisy predávajúceho sú odseky „Meno a priezvisko:  Rodné priezvisko:“. Hodnota ide hneď za popis.
 * Spoluvlastníci (uložení z LV) dostanú vlastný blok odsekov predávajúceho, oddelený odsekom „a“.
 */
function applyTrojdohodaParty(xml: string, d: ReservationData, filled: string[]): string {
  if (d.model !== 'trojdohoda') return xml;
  const paras = parasOf(xml);
  const replace = new Map<number, string>();
  let party = null as 'seller' | 'buyer' | null;
  const block: number[] = [];
  const bblock: number[] = [];
  const F = (k: string) => (d.fields?.[k] ?? '').trim() || null;
  const fillFor = (pXml: string, text: string, who: PartyVals, log: boolean): string => {
    let cur = pXml;
    const put = (re: RegExp, v: string | null | undefined, lbl: string) => {
      if (!v) return;
      const r = appendAfterLabel(cur, re, v);
      if (r.done) { cur = r.xml; if (log) filled.push(lbl); }
    };
    if (/^Meno a priezvisko:/.test(text)) { put(/^Meno a priezvisko:/, who.name, 'meno'); put(/Rodné priezvisko:/, who.birthName, 'rodné priezvisko'); }
    else if (/^Dátum narodenia:/.test(text)) { put(/^Dátum narodenia:/, who.birth, 'dátum narodenia'); put(/Rodné číslo:/, who.rc, 'rodné číslo'); }
    else if (/^Trvalý pobyt:/.test(text)) put(/^Trvalý pobyt:/, who.address, 'adresa');
    else if (/^Rodinný stav:/.test(text)) put(/^Rodinný stav:/, who.marital, 'rodinný stav');
    else if (/^Štátna príslušnosť:/.test(text)) { if (who.company) { cur = dashAfterLabel(cur, /^Štátna príslušnosť:/); if (log) filled.push('štátna príslušnosť (firma)'); } }
    else if (/^E-mail:/.test(text)) put(/^E-mail:/, [who.email, who.phone && `tel. ${who.phone}`].filter(Boolean).join(', '), 'kontakt');
    return cur;
  };
  paras.forEach((p, i) => {
    if (/^Budúci predávajúci$/.test(p.text)) party = 'seller';
    else if (/^Budúci kupujúci$/.test(p.text)) party = 'buyer';
    else if (/^Sprostredkovateľ\s*:/.test(p.text)) party = null;
    if (party === null) return;
    if (/^(Meno a priezvisko|Dátum narodenia|Trvalý pobyt|Rodinný stav|Štátna príslušnosť|E-mail):/.test(p.text)) {
      if (party === 'buyer') {
        bblock.push(i);
        const x = fillFor(p.xml, p.text, buyerVals(F), true);
        if (x !== p.xml) replace.set(i, x);
        return;
      }
      block.push(i);
      const x = fillFor(p.xml, p.text, sellerVals(d.seller, 0, F), true);
      if (x !== p.xml) replace.set(i, x);
    }
  });
  const co = d.coSellers ?? [];
  if (co.length && block.length) {
    const last = block[block.length - 1]!;
    const strip = (x: string) => x.replace(/ w14:(paraId|textId)="[^"]*"/g, '');
    let add = '';
    for (const [ci, c] of co.entries()) {
      add += '<w:p><w:r><w:t>a</w:t></w:r></w:p>' + block.map((i) => strip(fillFor(paras[i]!.xml, paras[i]!.text, sellerVals(c, ci + 1, F), false))).join('');
    }
    replace.set(last, (replace.get(last) ?? paras[last]!.xml) + add);
    filled.push('spoluvlastníci (predávajúci)');
  }
  // Druhý kupujúci (manželia, spoluvlastníci): kópia údajov kupujúceho za riadkom „a“.
  if ((F('buyer2_name') || F('buyer2_company')) && bblock.length) {
    const last = bblock[bblock.length - 1]!;
    const strip = (x: string) => x.replace(/ w14:(paraId|textId)="[^"]*"/g, '');
    const add = '<w:p><w:r><w:t>a</w:t></w:r></w:p>' + bblock.map((i) => strip(fillFor(paras[i]!.xml, paras[i]!.text, buyerVals(F, 'buyer2'), false))).join('');
    replace.set(last, (replace.get(last) ?? paras[last]!.xml) + add);
    filled.push('druhý kupujúci');
  }
  return applyParas(xml, replace);
}

// ───────── preberací protokol ─────────

export interface HandoverData {
  seller: Party;
  coSellers?: Party[];
  lv: StoredLv | null;
  kind: PropertyKind | null;
  mandate: { lvNo: string | null; parcelNo: string | null; areaM2: number | null };
  /** Adresa z karty náboru, ak LV nemáme. */
  address: string | null;
  signPlace: string | null;
  signDate: string | null;
  /** Kupujúci, stavy meračov, kľúče a poznámky z formulára (kľúče v doc-fields.ts). */
  fields?: Record<string, string>;
}

/** Jednoriadkový popis preberanej nehnuteľnosti z LV (byt, dom, pozemok), bez vlastníkov. */
export function describeProperty(d: Pick<HandoverData, 'lv' | 'kind' | 'mandate' | 'address'>, bare = false): string | null {
  const f = facts(d.lv, d.mandate);
  const place = [f.muni, f.ku && f.ku !== f.muni && `k. ú. ${f.ku}`, f.district && `okres ${f.district}`].filter(Boolean).join(', ');
  const lvText = lvNoFor(d.lv, d.kind) ?? f.lvNo;
  const lvNo = lvText ? `LV č. ${lvText}` : null;
  let core: string | null = null;
  if (d.kind === 'byt' && f.unit) {
    const fl = floorOf(f.unit.floor);
    core = [`byt č. ${f.unit.number}`, fl && (/^\d+\.$/.test(fl) ? `${fl} poschodie` : fl), f.unit.entrance && `vchod ${f.unit.entrance}`, d.address, f.bld && `bytový dom súp. č. ${f.bld.supisne}`, f.underNo && `parc. č. ${f.underNo}`].filter(Boolean).join(', ');
  } else if (d.kind === 'byt' && f.bld) {
    // Byt na LV nenájdený (číslo bytu je v inej časti výpisu alebo chýba): aspoň bytový dom.
    core = ['byt v bytovom dome', `súp. č. ${f.bld.supisne}`, f.underNo && `parc. č. ${f.underNo}`].filter(Boolean).join(' ') + (d.address ? `, ${d.address}` : '');
  } else if ((d.kind === 'dom' || d.kind === 'stavba') && f.bld) {
    core = [`${d.kind === 'dom' ? 'rodinný dom' : 'stavba'} súp. č. ${f.bld.supisne}`, d.address, f.underNo && `na parc. č. ${f.underNo}`, ...f.others.map((p) => `pozemok parc. č. ${p.number}`)].filter(Boolean).join(', ');
  } else if (d.kind === 'pozemok' && f.parcels.length) {
    core = `${f.parcels.length > 1 ? 'pozemky' : 'pozemok'} parc. č. ${f.parcels.map((p) => p.number).join(', ')}`;
  }
  // `bare`: bez obce, okresu a LV (dokument ich uvádza hneď za popisom, aby sa neopakovali).
  const parts = [d.address && !core ? d.address : null, core, bare ? null : place, bare ? null : lvNo].filter(Boolean);
  return parts.length ? parts.join(', ') : null;
}

export function fillHandoverXml(xmlIn: string, d: HandoverData): FillResult {
  let xml = xmlIn;
  const filled: string[] = [];
  const warnings: string[] = [];
  const desc = describeProperty(d);
  const f = facts(d.lv, d.mandate);
  if (!desc) warnings.push('K náboru nie je LV ani adresa. Určenie nehnuteľnosti doplňte ručne.');
  if (d.kind === 'byt' && !f.unit) warnings.push('Na LV sme nenašli číslo bytu. Doplňte ho ručne (číslo bytu, vchod, poschodie).');
  const signPlace = signPlaceSk(d.signPlace, [f.muni]);
  if (d.signPlace && !signPlace) warnings.push(`Miesto podpisu „${d.signPlace}“ sme nevedeli dať do 6. pádu („V … dňa“). Doplňte ho ručne.`);
  // Predávajúci: každý s vlastnou adresou; rovnaká adresa sa uvedie raz za menami („Eva a Peter, Krátka 5“).
  const people = [d.seller, ...(d.coSellers ?? [])];
  const sameAddr = people.every((x) => (x.address ?? '') === (d.seller.address ?? ''));
  const sellers = sameAddr
    ? [people.map((x) => x.name).join(people.length > 2 ? ', ' : ' a '), d.seller.address].filter(Boolean).join(', ')
    : people.map((x) => [x.name, x.address].filter(Boolean).join(', ')).join('; ');
  const HF = (k: string) => (d.fields?.[k] ?? '').trim() || null;
  const sellersText = companyLine(HF, 'seller1') ? companyLine(HF, 'seller1') : sellers;
  const oneBuyer = (k: string, name: string, addr: string) => (companyLine(HF, k) ? companyLine(HF, k) : [HF(name), HF(addr)].filter(Boolean).join(', ') || null);
  const buyerText = [oneBuyer('buyer', 'buyer_name', 'buyer_address'), oneBuyer('buyer2', 'buyer2_name', 'buyer2_address')].filter(Boolean).join(' a ') || null;
  const tabled = xml.replace(/<w:tbl>[\s\S]*?<\/w:tbl>/g, (tbl) => fillLabelTable(tbl, (l) => (
    l === 'elektrina' ? HF('meter_electricity') : l === 'plyn' ? HF('meter_gas') : l === 'voda – studená' ? HF('meter_water_cold') : l === 'voda – teplá' ? HF('meter_water_hot')
      : l === 'od bytu' || l === 'od domu' ? HF('keys_main') : l === 'od brány' ? HF('keys_gate') : l === 'od pivnice' ? HF('keys_cellar') : l === 'od schránky' ? HF('keys_mailbox') : null), filled));
  // Čísla meračov a poznámky k nim: stĺpce „Číslo merača“ a „poznámky“ v tom istom riadku ako stav merača.
  const METERS: Record<string, string> = { elektrina: 'electricity', plyn: 'gas', 'voda – studená': 'water_cold', 'voda – teplá': 'water_hot' };
  xml = tabled.replace(/<w:tbl>[\s\S]*?<\/w:tbl>/g, (tbl) => {
    const rows = readTable(tbl);
    const edits: { start: number; end: number; xml: string }[] = [];
    for (const row of rows) {
      const key = METERS[label(row[0]?.text ?? '')];
      if (!key) continue;
      ([[2, `meter_${key}_no`], [3, `meter_${key}_note`]] as const).forEach(([ci, fk]) => {
        const cell = row[ci], v = HF(fk);
        if (!cell || cell.text || !v) return;
        edits.push({ start: cell.start, end: cell.end, xml: fillCell(cell.xml, v, row[0]!.xml.match(/<w:rPr>[\s\S]*?<\/w:rPr>/)?.[0] ?? '') });
        filled.push(fk.endsWith('_no') ? 'číslo merača' : 'poznámka k meraču');
      });
    }
    let o = tbl;
    for (const e of edits.sort((a, b) => b.start - a.start)) o = o.slice(0, e.start) + e.xml + o.slice(e.end);
    return o;
  });
  const paras = parasOf(xml);
  const replace = new Map<number, string>();
  paras.forEach((p, i) => {
    const put = (re: RegExp, v: string | null, lbl: string) => {
      if (!v) return;
      const r = appendAfterLabel(p.xml, re, v);
      if (r.done) { replace.set(i, r.xml); filled.push(lbl); }
    };
    if (/^Predávajúci:/.test(p.text)) put(/^Predávajúci:/, sellersText, 'predávajúci');
    else if (/^Kupujúci:/.test(p.text)) put(/^Kupujúci:/, buyerText, 'kupujúci');
    else if (/^Poznámky k stavu nehnuteľnosti:/.test(p.text)) put(/^Poznámky k stavu nehnuteľnosti:/, HF('notes'), 'poznámky k stavu');
    else if (/^Určenie preberanej nehnuteľnosti:/.test(p.text)) put(/^Určenie preberanej nehnuteľnosti:/, desc, 'určenie nehnuteľnosti');
    else if (/^V \.{3,}.*dňa/.test(p.text)) {
      const r = fillParagraphXml(p.xml, [signPlace, d.signDate]);
      if (r.count) { replace.set(i, r.xml); filled.push('miesto a dátum podpisu'); }
    }
  });
  return { xml: applyParas(xml, replace), filled: [...new Set(filled)], warnings };
}

// ───────── .docx ─────────

function withDocument<T extends FillResult>(docx: Uint8Array, run: (xml: string) => T): { bytes: Uint8Array; filled: string[]; warnings: string[] } {
  let files: Record<string, Uint8Array>;
  try { files = unzipSync(docx); } catch { throw new TemplateError('Šablóna nie je platný Word dokument.'); }
  const doc = files['word/document.xml'];
  if (!doc) throw new TemplateError('Šablóna nie je platný Word dokument.');
  const src = strFromU8(doc);
  const r = run(src);
  files['word/document.xml'] = strToU8(clearFilledHighlights(src, r.xml));
  return { bytes: zipSync(files, { level: 6 }), filled: r.filled, warnings: r.warnings };
}

export const fillReservationDocx = (docx: Uint8Array, d: ReservationData) => withDocument(docx, (xml) => fillReservationXml(xml, d));
export const fillHandoverDocx = (docx: Uint8Array, d: HandoverData) => withDocument(docx, (xml) => fillHandoverXml(xml, d));
