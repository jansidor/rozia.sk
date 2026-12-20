/**
 * Faktúry a dobropisy (modul Financie → Faktúry, migrácia 0022, fáza F1: PDF).
 * Sumy, čísla a pravidlá vystavenia určuje databáza (issue_invoice). Tu je len tvar riadkov, kontrola formulára vystavovateľa
 * (tie isté pravidlá vynucuje save_billing_entity) a pomocné texty pre zobrazenie a tlač.
 */
export type InvoiceKind = 'faktura' | 'dobropis';
export type InvoiceStatus = 'vystavena' | 'uhradena';

export const INVOICE_KIND_LABEL: Record<InvoiceKind, string> = { faktura: 'Faktúra', dobropis: 'Dobropis' };
export const INVOICE_STATUS_LABEL: Record<InvoiceStatus, string> = { vystavena: 'Neuhradená', uhradena: 'Uhradená' };

export interface PartySnapshot {
  name?: string | null;
  trade_name?: string | null;
  legal_form?: string | null;
  ico?: string | null;
  dic?: string | null;
  ic_dph?: string | null;
  vat_payer?: boolean | null;
  street?: string | null;
  city?: string | null;
  zip?: string | null;
  country?: string | null;
  address?: string | null;
  iban?: string | null;
  bic?: string | null;
  bank_name?: string | null;
  email?: string | null;
}

export interface InvoiceRow {
  id: string;
  kind: InvoiceKind;
  number: string;
  mandate_id: string | null;
  broker_id: string | null;
  credited_invoice_id: string | null;
  issue_date: string;
  taxable_date: string;
  due_date: string;
  var_symbol: string | null;
  supplier: PartySnapshot;
  customer: PartySnapshot;
  customer_type: 'b2b' | 'b2c';
  description: string;
  net: number;
  vat: number;
  gross: number;
  vat_rate: number;
  status: InvoiceStatus;
  paid_at: string | null;
  note: string | null;
}

export interface BillingEntity {
  id: string;
  name: string;
  trade_name: string | null;
  legal_form: 'fo' | 'sro';
  valid_from: string;
  valid_to: string | null;
  payouts_issuer: boolean;
  ico: string;
  dic: string | null;
  ic_dph: string | null;
  vat_payer_from: string | null;
  street: string;
  city: string;
  zip: string;
  iban: string | null;
  bic: string | null;
  bank_name: string | null;
  email: string | null;
}

/** Dátum „2026-12-08“ ako 8. 12. 2026 (bez posunu časovej zóny, ide o kalendárny dátum). */
export function dateLabel(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  return m ? `${Number(m[3])}. ${Number(m[2])}. ${m[1]}` : '–';
}

/** IBAN po štvoriciach: SK31 1200 0000 1987 4263 7541. */
export const formatIban = (iban: string | null | undefined): string => (iban ?? '').replace(/\s/g, '').replace(/(.{4})(?=.)/g, '$1 ');

export const money = (n: number | string | null | undefined): string =>
  n == null ? '–' : new Intl.NumberFormat('sk-SK', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n));

/** Čo ešte chýba vystavovateľovi, aby sa dala vystaviť ostrá faktúra (rovnaké pravidlo ako issue_invoice). */
export function entityGaps(e: Pick<BillingEntity, 'dic' | 'iban'> | null): string[] {
  if (!e) return ['Nie je nastavený vystavovateľ'];
  return [...(e.dic ? [] : ['DIČ']), ...(e.iban ? [] : ['IBAN'])];
}

/** Vystavovateľ platný v daný deň (najnovší začiatok platnosti vyhráva), ako v databáze. */
export function currentEntity<T extends Pick<BillingEntity, 'valid_from' | 'valid_to'> & { active?: boolean }>(list: readonly T[], today: string): T | null {
  const ok = list.filter((e) => e.active !== false && e.valid_from <= today && (e.valid_to == null || e.valid_to >= today));
  return ok.sort((a, b) => b.valid_from.localeCompare(a.valid_from))[0] ?? null;
}

/** Všetci vystavovatelia platní v daný deň (môže ich platiť viac naraz, napr. dve s. r. o. a SZČO), najnovší začiatok prvý. */
export function currentEntities<T extends Pick<BillingEntity, 'valid_from' | 'valid_to' | 'name'> & { active?: boolean }>(list: readonly T[], today: string): T[] {
  return list
    .filter((e) => e.active !== false && e.valid_from <= today && (e.valid_to == null || e.valid_to >= today))
    .sort((a, b) => b.valid_from.localeCompare(a.valid_from) || a.name.localeCompare(b.name, 'sk'));
}

/** Zostáva zdanená? Účtuje sa DPH vystavovateľa k dátumu dodania (rovnako ako v databáze). */
export const chargesVat = (e: Pick<BillingEntity, 'ic_dph' | 'vat_payer_from'>, taxableDate: string): boolean =>
  Boolean(e.ic_dph && e.vat_payer_from && e.vat_payer_from <= taxableDate);

/** Pre každú faktúru súčet jej dobropisov bez DPH. */
export function creditedNet(rows: readonly Pick<InvoiceRow, 'kind' | 'credited_invoice_id' | 'net'>[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) {
    if (r.kind === 'dobropis' && r.credited_invoice_id) out.set(r.credited_invoice_id, Math.round(((out.get(r.credited_invoice_id) ?? 0) + Number(r.net)) * 100) / 100);
  }
  return out;
}

/** Obchody, ktoré čakajú na faktúru: majú zaúčtovanú províziu a žiadnu faktúru, ktorá by nebola celá vrátená dobropisom. */
export function awaitingInvoice<T extends { mandate_id: string }>(
  commissions: readonly T[],
  invoices: readonly Pick<InvoiceRow, 'id' | 'kind' | 'mandate_id' | 'credited_invoice_id' | 'net'>[],
): T[] {
  const credited = creditedNet(invoices);
  const invoiced = new Set(
    invoices.filter((i) => i.kind === 'faktura' && i.mandate_id && (credited.get(i.id) ?? 0) < Number(i.net)).map((i) => i.mandate_id as string),
  );
  return commissions.filter((c) => !invoiced.has(c.mandate_id));
}

export interface EntityForm {
  id: string | null;
  name: string;
  tradeName: string | null;
  legalForm: 'fo' | 'sro';
  validFrom: string;
  validTo: string | null;
  ico: string;
  dic: string | null;
  icDph: string | null;
  vatPayerFrom: string | null;
  street: string;
  city: string;
  zip: string;
  iban: string | null;
  bic: string | null;
  bankName: string | null;
  email: string | null;
  payoutsIssuer: boolean;
}

const squash = (s: string) => s.replace(/\s/g, '');
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

/** Kontrola formulára vystavovateľa (tie isté pravidlá vynucuje save_billing_entity). Vráti hodnoty alebo chybu v slovenčine. */
export function parseEntityForm(get: (key: string) => string): { ok: true; value: EntityForm } | { ok: false; error: string } {
  const s = (k: string) => get(k).trim();
  const name = s('name');
  if (!name || name.length > 200) return { ok: false, error: 'Uveďte názov vystavovateľa' };
  const legalForm = s('legal_form') === 'sro' ? 'sro' : 'fo';
  const validFrom = s('valid_from');
  const validTo = s('valid_to') || null;
  const vatFrom = s('vat_payer_from') || null;
  if (!isDate(validFrom) || (validTo && !isDate(validTo)) || (vatFrom && !isDate(vatFrom)) || (validTo && validTo < validFrom)) {
    return { ok: false, error: 'Neplatné údaje vystavovateľa' };
  }
  const ico = squash(s('ico'));
  if (!/^\d{8}$/.test(ico)) return { ok: false, error: 'Neplatné IČO' };
  const dic = squash(s('dic')) || null;
  if (dic && !/^\d{10}$/.test(dic)) return { ok: false, error: 'Neplatné DIČ' };
  const icDph = squash(s('ic_dph')).toUpperCase() || null;
  if (icDph && (!/^SK\d{10}$/.test(icDph) || !dic || icDph !== `SK${dic}`)) return { ok: false, error: 'Neplatný IČ DPH' };
  const iban = squash(s('iban')).toUpperCase() || null;
  if (iban && !/^SK\d{22}$/.test(iban)) return { ok: false, error: 'Neplatný IBAN' };
  const street = s('street');
  const city = s('city');
  const zip = s('zip');
  if (!street || !city || !zip || street.length > 200 || city.length > 100 || zip.length > 20) return { ok: false, error: 'Neplatné údaje vystavovateľa' };
  const id = s('id');
  return {
    ok: true,
    value: {
      id: id || null, name, tradeName: s('trade_name') || null, legalForm, validFrom, validTo, ico, dic, icDph, vatPayerFrom: vatFrom,
      street, city, zip, iban, bic: s('bic') || null, bankName: s('bank_name') || null, email: s('email') || null,
      payoutsIssuer: get('payouts_issuer') === '1',
    },
  };
}
