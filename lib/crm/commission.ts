/**
 * Provízie z uzavretých obchodov (modul Financie → Provízie, migrácia 0018).
 * Výpočet, ktorý sa ukladá, robí databáza (record_commission). Tu je rovnaký výpočet pre prehľad makléra
 * (aktuálne pásmo, koľko chýba do 70 %) a kontrola formulára admina. Staré pásmo 60/70 % platí len záložne, kým úrovne
 * nemajú koeficient (0068); test (tests/commission.test.ts) stráži, že sedí s migráciou 0018.
 */

import { zonedYmd } from '@/lib/crm/zone';

export const MAX_SHARE = 0.7;
export const WINDOW_DAYS = 365;
/** Hranica vyššieho pásma (20 000 € hrubej provízie za 12 mesiacov). */
export const TOP_TIER_FROM = 20_000;

export type CommissionStatus = 'schvalena' | 'vyplatena';
export const COMMISSION_STATUS_LABEL: Record<CommissionStatus, string> = { schvalena: 'Na vyplatenie', vyplatena: 'Vyplatená' };

export interface CommissionRow {
  mandate_id: string;
  broker_id: string;
  closed_at: string;
  sale_price: number | null;
  gross: number;
  gci_12m: number;
  share: number;
  broker_amount: number;
  company_amount: number;
  status: CommissionStatus;
  paid_at: string | null;
  note: string | null;
}

/** Podiel makléra podľa hrubej provízie za 12 mesiacov (nikdy viac ako 70 %). */
export const commissionShare = (gci12m: number): number => Math.min(MAX_SHARE, Math.max(0, gci12m) < TOP_TIER_FROM ? 0.6 : 0.7);

/** Rozdelenie hrubej provízie: maklér (zaokrúhlené na centy ako v databáze) a zvyšok Rozia. */
export function splitCommission(gross: number, share: number): { broker: number; company: number } {
  const broker = Math.round(gross * share * 100) / 100;
  return { broker, company: Math.round((gross - broker) * 100) / 100 };
}

const DAY = 86_400_000;

/** Hrubá provízia makléra za 365 dní pred okamihom `at` (okno ako v databáze: od at − 365 dní vrátane, do at bez). */
export function gciBefore(rows: readonly Pick<CommissionRow, 'closed_at' | 'gross'>[], at: Date): number {
  const end = at.getTime();
  const start = end - WINDOW_DAYS * DAY;
  return rows.reduce((sum, r) => {
    const t = Date.parse(r.closed_at);
    return t >= start && t < end ? sum + Number(r.gross) : sum;
  }, 0);
}

export interface BrokerSummary {
  /** Hrubá provízia za posledných 365 dní (vrátane dnešných obchodov). */
  gci12m: number;
  /** Podiel, ktorý by dostal obchod uzavretý teraz. */
  shareNow: number;
  /** Podiel určil admin percentom na karte používateľa (nie pásmo). */
  manual: boolean;
  /** Koľko hrubej provízie chýba do 70 % (0, ak už má 70 %). */
  toTopTier: number;
  unpaid: number;
  paidThisYear: number;
  count: number;
}

/** Vyplatené v kalendárnom roku `now` podľa času v Bratislave (server beží v UTC, 1. 1. po polnoci patrí už do nového roka). */
export function paidInYear(rows: readonly Pick<CommissionRow, 'status' | 'paid_at' | 'broker_amount'>[], now: Date): number {
  const year = zonedYmd(now).y;
  return rows
    .filter((r) => r.status === 'vyplatena' && r.paid_at && zonedYmd(new Date(r.paid_at)).y === year)
    .reduce((s, r) => s + Number(r.broker_amount), 0);
}

export function brokerSummary(rows: readonly CommissionRow[], now: Date = new Date(), manualPct: number | null = null): BrokerSummary {
  const gci12m = gciBefore(rows, new Date(now.getTime() + 1));
  return {
    gci12m,
    shareNow: manualPct != null ? manualPct / 100 : commissionShare(gci12m),
    manual: manualPct != null,
    toTopTier: manualPct != null ? 0 : Math.max(0, TOP_TIER_FROM - gci12m),
    unpaid: rows.filter((r) => r.status === 'schvalena').reduce((s, r) => s + Number(r.broker_amount), 0),
    paidThisYear: paidInYear(rows, now),
    count: rows.length,
  };
}

/** Návrh hrubej provízie pre formulár: cena × provízia náboru v % (len predvyplnenie, admin ju prepíše). */
export function suggestGross(price: number | null, pct: number | null): number | null {
  if (price == null || pct == null || !(price > 0) || !(pct > 0)) return null;
  return Math.round(price * pct) / 100;
}

/** Suma zo slovenského zápisu: „120 000“, „4 500,50“, „4500.5“. Prázdne → null, nezmysel → NaN. */
export function parseAmount(raw: string): number | null {
  const s = raw.replace(/[\s €]/g, '').replace(',', '.');
  if (s === '') return null;
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(s)) return NaN;
  return Number(s);
}

export type CommissionForm = { ok: true; salePrice: number | null; gross: number; note: string | null } | { ok: false; error: string };

/** Kontrola formulára zaúčtovania (tie isté pravidlá vynucuje databáza). */
export function parseCommissionForm(salePriceRaw: string, grossRaw: string, noteRaw: string): CommissionForm {
  const salePrice = parseAmount(salePriceRaw);
  const gross = parseAmount(grossRaw);
  const note = noteRaw.trim() || null;
  if (gross == null || Number.isNaN(gross) || gross <= 0 || gross > 10_000_000) return { ok: false, error: 'Zadajte hrubú províziu' };
  if (salePrice != null && (Number.isNaN(salePrice) || salePrice <= 0 || salePrice > 1_000_000_000)) return { ok: false, error: 'Skontrolujte predajnú cenu' };
  if (salePrice != null && gross > salePrice) return { ok: false, error: 'Provízia je vyššia ako predajná cena' };
  if (note && note.length > 500) return { ok: false, error: 'Poznámka je príliš dlhá' };
  return { ok: true, salePrice, gross, note };
}

export const pctLabel = (share: number): string => `${Math.round(share * 100)} %`;

/** Podiel a nápoveda podľa kariérnej úrovne (career_status, 0067/0068). Ručné percento určené adminom má prednosť, bez koeficientov úrovní platí staré pásmo. */
export function levelShareInfo(
  c: { deals: number; level_name: string | null; next_name: string | null; next_min: number | null; level_coef?: number | null; next_coef?: number | null } | null,
  manualPct: number | null,
  fallbackShare: number,
): { share: number; source: 'manual' | 'level' | 'band'; hint: string } {
  if (manualPct != null) return { share: manualPct / 100, source: 'manual', hint: 'určil admin' };
  if (c && c.level_coef != null) {
    const share = Math.min(Number(c.level_coef), MAX_SHARE);
    const left = c.next_name && c.next_min != null ? Math.max(c.next_min - Number(c.deals), 0) : 0;
    const nf = new Intl.NumberFormat('sk-SK', { maximumFractionDigits: 1 });
    const word = !Number.isInteger(left) ? 'obchodu' : left === 1 ? 'obchod' : left >= 2 && left <= 4 ? 'obchody' : 'obchodov';
    const next = c.next_name && c.next_coef != null ? ` (${Math.round(Math.min(Number(c.next_coef), MAX_SHARE) * 100)} %)` : '';
    const hint = c.next_name && left > 0 ? `Úroveň ${c.level_name ?? ''}. Do úrovne ${c.next_name}${next} chýba ${nf.format(left)} ${word}` : `Úroveň ${c.level_name ?? ''}, najvyššia`;
    return { share, source: 'level', hint: hint.replace('Úroveň . ', '') };
  }
  return { share: fallbackShare, source: 'band', hint: 'Úrovne ešte nemajú nastavené percento' };
}
