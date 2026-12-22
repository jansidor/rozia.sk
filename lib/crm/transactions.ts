/**
 * Zoznam Transakcie (rovnaký tvar ako v pôvodnom CRM): uzavreté obchody (nábory v stave Predaný) a ich zaúčtovaná provízia.
 * Nevzniká nová evidencia peňazí, všetko sa číta z mandates a deal_commissions (0018).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { cleanSearch } from '@/lib/crm/listing';
import { propertyTypeLabel, transactionLabel } from '@/lib/crm/mandate';

export interface TransactionRow {
  id: string; typ: string; transaction: string; title: string; address: string | null;
  brokerId: string; branchId: string | null; closedAt: string | null;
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

type One<T> = T | T[] | null;
interface Raw {
  id: string; title: string; transaction: string; property_type: string | null; address: string | null; broker_id: string; branch_id: string | null; closed_at: string | null;
  commission: One<{ closed_at: string; sale_price: number | null; gross: number; share: number; broker_amount: number }>;
}
const first = <T,>(v: One<T>): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

export async function loadTransactions(supa: SupabaseClient, f: Pick<TransactionFilters, 'typ' | 'makler' | 'pobocka' | 'q'>): Promise<{ rows: TransactionRow[]; error: boolean }> {
  let query = supa
    .from('mandates')
    .select('id, title, transaction, property_type, address, broker_id, branch_id, closed_at, commission:deal_commissions(closed_at, sale_price, gross, share, broker_amount)')
    .eq('status', 'predany')
    .order('closed_at', { ascending: false, nullsFirst: false })
    .limit(2000);
  if (f.typ) query = query.eq('transaction', f.typ);
  if (f.makler) query = query.eq('broker_id', f.makler);
  if (f.pobocka) query = query.eq('branch_id', f.pobocka);
  if (f.q) query = query.or(`title.ilike.%${f.q}%,address.ilike.%${f.q}%`);
  const { data, error } = await query;
  const rows = ((data ?? []) as unknown as Raw[]).map<TransactionRow>((r) => {
    const c = first(r.commission);
    return {
      id: r.id, typ: `${transactionLabel(r.transaction)} · ${propertyTypeLabel(r.property_type)}`, transaction: r.transaction,
      title: r.title, address: r.address, brokerId: r.broker_id, branchId: r.branch_id, closedAt: c?.closed_at ?? r.closed_at,
      salePrice: c?.sale_price == null ? null : Number(c.sale_price), gross: c ? Number(c.gross) : null,
      share: c ? Number(c.share) : null, net: c ? Number(c.broker_amount) : null, booked: c !== null,
    };
  });
  return { rows, error: Boolean(error) };
}
