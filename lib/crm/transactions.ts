/**
 * Zoznam Transakcie (rovnaký tvar ako v pôvodnom CRM): uzavreté obchody (nábory v stave Predaný) a ich zaúčtovaná provízia.
 * Nevzniká nová evidencia peňazí, všetko sa číta z mandates a deal_commissions (0018).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { cleanSearch } from '@/lib/crm/listing';
import { propertyTypeLabel, transactionLabel } from '@/lib/crm/mandate';

export interface TransactionRow {
  id: string; typ: string; transaction: string; title: string; address: string | null;
  brokerId: string; brokerName: string; branchId: string | null; closedAt: string | null;
  salePrice: number | null; gross: number | null; share: number | null; net: number | null; booked: boolean;
}

export const PAGE_SIZES = [10, 25, 50, 100] as const;

export interface TransactionFilters { typ: '' | 'predaj' | 'prenajom'; makler: string; pobocka: string; q: string; n: number; p: number }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseTransactionFilters(sp: { typ?: string; makler?: string; pobocka?: string; q?: string; n?: string; p?: string }): TransactionFilters {
  const n = Number(sp.n);
  const p = Number(sp.p);
  return {
    typ: sp.typ === 'predaj' || sp.typ === 'prenajom' ? sp.typ : '',
    makler: sp.makler && UUID.test(sp.makler) ? sp.makler : '',
    pobocka: sp.pobocka && UUID.test(sp.pobocka) ? sp.pobocka : '',
    q: cleanSearch(sp.q),
    n: (PAGE_SIZES as readonly number[]).includes(n) ? n : 10,
    p: Number.isInteger(p) && p >= 1 && p <= 10_000 ? p : 1,
  };
}

/** Odkaz na zoznam so zmeneným filtrom; predvolené hodnoty sa do URL nepíšu. */
export function transactionsHref(f: TransactionFilters, patch: Partial<TransactionFilters> = {}, base = '/crm/transakcie/'): string {
  const x = { ...f, ...patch };
  const q = new URLSearchParams();
  if (x.typ) q.set('typ', x.typ);
  if (x.makler) q.set('makler', x.makler);
  if (x.pobocka) q.set('pobocka', x.pobocka);
  if (x.q) q.set('q', x.q);
  if (x.n !== 10) q.set('n', String(x.n));
  if (x.p !== 1) q.set('p', String(x.p));
  const s = q.toString();
  return s ? `${base}?${s}` : base;
}

interface Raw {
  id: string; title: string; transaction: string; property_type: string | null; address: string | null; broker_id: string; broker_name: string | null;
  branch_id: string | null; closed_at: string | null; c_closed_at: string | null; sale_price: number | null; gross: number | null;
  share: number | null; broker_amount: number | null;
}

/**
 * Zoznam číta funkcia list_transactions (0059): admin a manažér vidia všetky obchody, maklér len svoje, iné roly nič.
 * Filtre sa použijú tu, zoznam má najviac 2000 riadkov.
 */
export function filterTransactions(rows: TransactionRow[], f: Pick<TransactionFilters, 'typ' | 'makler' | 'pobocka' | 'q'>): TransactionRow[] {
  const q = f.q.toLowerCase();
  return rows.filter((r) => (!f.typ || r.transaction === f.typ) && (!f.makler || r.brokerId === f.makler) && (!f.pobocka || r.branchId === f.pobocka)
    && (!q || r.title.toLowerCase().includes(q) || (r.address ?? '').toLowerCase().includes(q)));
}

/** Všetky obchody, ktoré smie volajúci vidieť (bez filtrov). Filtre: filterTransactions. */
export async function loadTransactions(supa: SupabaseClient): Promise<{ rows: TransactionRow[]; error: boolean }> {
  const { data, error } = await supa.rpc('list_transactions');
  const rows = ((data ?? []) as Raw[])
    .map<TransactionRow>((r) => ({
      id: r.id, typ: `${transactionLabel(r.transaction)} · ${propertyTypeLabel(r.property_type)}`, transaction: r.transaction,
      title: r.title, address: r.address, brokerId: r.broker_id, brokerName: r.broker_name ?? '–', branchId: r.branch_id, closedAt: r.c_closed_at ?? r.closed_at,
      salePrice: r.sale_price == null ? null : Number(r.sale_price), gross: r.gross == null ? null : Number(r.gross),
      share: r.share == null ? null : Number(r.share), net: r.broker_amount == null ? null : Number(r.broker_amount), booked: r.gross != null,
    }));
  return { rows, error: Boolean(error) };
}
