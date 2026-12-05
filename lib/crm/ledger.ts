/**
 * Denník pohybov provízií (Financie → Denník pohybov, migrácia 0020). Riadky zapisuje len databáza (trigger na deal_commissions),
 * tu sú popisy, súčty a export do CSV. Každý riadok je rozdiel, nie stav: súčet „broker“ − súčet „payout“ = zostatok na vyplatenie.
 */
export type LedgerKind = 'zauctovanie' | 'oprava' | 'prepocet' | 'vyplata' | 'storno_vyplaty' | 'zrusenie';

export const LEDGER_KIND_LABEL: Record<LedgerKind, string> = {
  zauctovanie: 'Zaúčtovanie',
  oprava: 'Oprava sumy',
  prepocet: 'Prepočet pásma',
  vyplata: 'Výplata',
  storno_vyplaty: 'Storno výplaty',
  zrusenie: 'Zrušenie (obchod znova otvorený)',
};

export interface LedgerRow {
  id: number;
  at: string;
  mandate_id: string;
  broker_id: string;
  kind: LedgerKind;
  gross: number;
  broker: number;
  company: number;
  payout: number;
  share: number | null;
  actor: string | null;
  note: string | null;
}

export interface LedgerTotals { count: number; gross: number; broker: number; company: number; payout: number; balance: number }

const cents = (n: number) => Math.round(n * 100) / 100;

/** Súčty riadkov; `balance` = nárok makléra − vyplatené (pri celom denníku = na vyplatenie). */
export function ledgerTotals(rows: readonly Pick<LedgerRow, 'gross' | 'broker' | 'company' | 'payout'>[]): LedgerTotals {
  const sum = (f: (r: (typeof rows)[number]) => number) => cents(rows.reduce((s, r) => s + Number(f(r)), 0));
  const broker = sum((r) => r.broker);
  const payout = sum((r) => r.payout);
  return { count: rows.length, gross: sum((r) => r.gross), broker, company: sum((r) => r.company), payout, balance: cents(broker - payout) };
}

/** Suma so znamienkom pre denník: „+1 200,00 €“, „−600,00 €“, nula ako pomlčka. */
export function signedEur(n: number): string {
  const v = cents(Number(n));
  if (v === 0) return '–';
  const abs = new Intl.NumberFormat('sk-SK', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(v));
  return `${v > 0 ? '+' : '−'}${abs}`;
}

/** Bunka CSV: úvodzovky podľa potreby a ochrana pred vzorcami v Exceli (=, +, −, @ na začiatku textu). */
export function csvCell(v: string | number | null | undefined): string {
  if (v == null) return '';
  if (typeof v === 'number') return String(v).replace('.', ',');
  const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** CSV pre Excel (bodkočiarka, desatinná čiarka, BOM kvôli diakritike). */
export function toCsv(header: readonly string[], rows: readonly (readonly (string | number | null | undefined)[])[]): string {
  return '﻿' + [header, ...rows].map((r) => r.map(csvCell).join(';')).join('\r\n') + '\r\n';
}
