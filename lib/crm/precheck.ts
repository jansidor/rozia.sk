import type { StoredLv } from '@/lib/crm/lv';
import { lvIsSplit } from '@/lib/crm/lv';

/**
 * Kontrola pred podpisom: čo v zmluve ostane prázdne, či podiely vlastníkov dávajú celok a či nie je LV starý.
 * Len upozorňuje, nič neblokuje (dokumenty sa dajú stiahnuť aj bez splnenia). Čistá funkcia, údaje načíta stránka náboru.
 */
export type CheckLevel = 'chyba' | 'pozor' | 'ok';
export interface CheckItem { level: CheckLevel; text: string }

/** LV starší ako toľko dní sa odporúča pred podpisom znova overiť (ťarcha mohla pribudnúť). */
export const LV_STALE_DAYS = 14;

export interface PrecheckInput {
  kind: string | null;
  client: { name: string; address: string | null; birthDate: string | null; phone: string | null; email: string | null } | null;
  mandate: { lvNo: string | null; parcelNo: string | null; areaM2: number | null; price: number | null };
  lv: StoredLv | null;
  owners: { share: string | null; address: string | null; birthDate: string | null }[];
  worksheet: { street: string | null; number: string | null; area: number | null };
  now: Date;
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

/** Súčet podielov „1/2“, „3/8“… → zlomok v základnom tvare, alebo null, ak niektorý podiel chýba či je neplatný. */
export function sumShares(shares: (string | null)[]): [number, number] | null {
  let n = 0, d = 1;
  for (const s of shares) {
    const m = s?.match(/^(\d{1,9})\/(\d{1,9})$/);
    if (!m || Number(m[2]) === 0) return null;
    const a = Number(m[1]), b = Number(m[2]);
    n = n * b + a * d; d *= b;
    const g = gcd(n, d) || 1; n /= g; d /= g;
    if (d > 1e9) return null;
  }
  return [n, d];
}

const isBuilding = (k: string | null) => ['byt', 'byty', 'dom', 'domy', 'stavba', 'stavby', 'chata', 'chaty'].includes(k ?? '');
const isFlat = (k: string | null) => k === 'byt' || k === 'byty';
const isLand = (k: string | null) => k === 'pozemok' || k === 'pozemky';

const skDay = (iso: string) => iso.split('-').reverse().map(Number).join('. ');
const daysBetween = (a: Date, b: Date) => Math.floor((a.getTime() - b.getTime()) / 86_400_000);

export function contractCheck(i: PrecheckInput): CheckItem[] {
  const out: CheckItem[] = [];
  const add = (level: CheckLevel, text: string) => out.push({ level, text });

  // Predávajúci
  const c = i.client;
  if (!c) add('chyba', 'Chýba klient (predávajúci).');
  else {
    const missing: string[] = [];
    if (!(c.address ?? '').trim()) missing.push('adresa');
    if (!c.birthDate) missing.push('dátum narodenia');
    if (!c.phone && !c.email) missing.push('telefón alebo e-mail');
    if (missing.length) add('chyba', `Predávajúci nemá doplnené: ${missing.join(', ')}. V zmluve ostane prázdne miesto.`);
    else add('ok', 'Údaje predávajúceho sú úplné.');
  }

  // Nehnuteľnosť
  const prop: string[] = [];
  if (!i.mandate.lvNo && !i.lv?.lvNo) prop.push('číslo LV');
  if (!i.kind) prop.push('typ nehnuteľnosti');
  if (!i.mandate.price) prop.push('cena');
  if (isBuilding(i.kind) && !i.worksheet.street && !i.worksheet.number) prop.push('ulica a číslo (pracovný list)');
  if (isFlat(i.kind) && !i.mandate.areaM2 && !i.worksheet.area) prop.push('výmera bytu');
  if (isLand(i.kind) && !i.mandate.parcelNo && !(i.lv?.parcels.length)) prop.push('parcela');
  if (prop.length) add('chyba', `Nehnuteľnosť nemá doplnené: ${prop.join(', ')}.`);
  else add('ok', 'Údaje nehnuteľnosti sú úplné.');

  // LV: načítaný a nie starý
  if (!i.lv) {
    add('pozor', 'LV nie je načítaný. Opis nehnuteľnosti, podiel a spoluvlastníci sa nedoplnia. Načítajte ho cez Nový nábor z LV alebo Vlastníci z LV.');
  } else {
    // Stav údajov z výpisu („Údaje platné k“), pri viacerých LV každý zvlášť. Čas nahratia sa nikdy nepoužije namiesto neho.
    const dates = i.lv.asOfByLv && i.lv.asOfByLv.length > 1 ? i.lv.asOfByLv : [{ lvNo: i.lv.lvNo ?? '', asOf: i.lv.asOf ?? null }];
    const label = (no: string) => (dates.length > 1 || no ? `LV č. ${no || '?'}` : 'LV');
    const fresh: string[] = [];
    for (const d of dates) {
      const t = d.asOf ? Date.parse(`${d.asOf}T00:00:00Z`) : NaN;
      if (Number.isNaN(t)) add('pozor', `${label(d.lvNo)}: vo výpise sa nenašiel dátum stavu údajov, preto nevieme povedať, či je aktuálny. Stiahnite si čerstvý výpis a načítajte ho znova.`);
      else {
        const age = daysBetween(i.now, new Date(t));
        if (age > LV_STALE_DAYS) add('pozor', `${label(d.lvNo)}: stav údajov je z ${skDay(d.asOf!)} (${age} dní). Pred podpisom si stiahnite nový výpis, ťarcha mohla pribudnúť.`);
        else fresh.push(`${label(d.lvNo)} (stav ${skDay(d.asOf!)})`);
      }
    }
    if (fresh.length) add('ok', `Výpis je čerstvý: ${fresh.join(', ')}.`);
    if (lvIsSplit(i.lv) && (!i.lv.landShare || !i.lv.buildingShare)) add('pozor', `Stavba je na LV č. ${i.lv.buildingLvNo} a pozemok na LV č. ${i.lv.landLvNo}, no podiel klienta nemáme na oboch. Skontrolujte podiely.`);
  }
  add('pozor', 'Ťarchy (záložné právo, vecné bremeno, exekúcia) Rozia neukladá. Pred podpisom si ich prečítajte priamo na LV.');

  // Vlastníci a podiely
  const expected = i.lv?.ownerCount ?? null;
  if (i.owners.length === 0) {
    if (expected && expected > 1) add('chyba', `Na LV je ${expected} vlastníkov, no uložený je ani jeden. Spoluvlastníci sa do zmluvy nedoplnia. Použite Vlastníci z LV.`);
    else if (!i.lv) add('pozor', 'Vlastníci nie sú uložení, nedá sa overiť, či podiely dávajú celok.');
    else add('ok', 'Na LV je jeden vlastník.');
  } else {
    if (expected && expected !== i.owners.length) add('chyba', `Na LV je ${expected} vlastníkov, v nábore uložených ${i.owners.length}. Zmluva by nemala všetkých predávajúcich.`);
    const sum = sumShares(i.owners.map((o) => o.share));
    if (!sum) add('pozor', 'U niektorého vlastníka chýba podiel, nedá sa overiť, či dávajú celok.');
    else if (sum[0] !== sum[1]) add('chyba', `Podiely vlastníkov dávajú ${sum[0]}/${sum[1]}, nie celok (1/1). Chýba vlastník alebo je podiel zlý.`);
    else add('ok', `Podiely ${i.owners.length} ${i.owners.length === 1 ? 'vlastníka dávajú' : 'vlastníkov dávajú'} celok.`);
    const gaps = i.owners.filter((o) => !o.address || !o.birthDate).length;
    if (gaps) add('pozor', `${gaps} ${gaps === 1 ? 'vlastník nemá' : 'vlastníci nemajú'} adresu alebo dátum narodenia. V zmluve ostanú prázdne miesta.`);
  }
  return out;
}

/** Najvyššia závažnosť zo zoznamu, na obrys a nadpis panelu. */
export const worstLevel = (items: CheckItem[]): CheckLevel => (items.some((x) => x.level === 'chyba') ? 'chyba' : items.some((x) => x.level === 'pozor') ? 'pozor' : 'ok');
