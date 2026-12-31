/** Načítanie zoznamu Nehnuteľnosti (nábory) pre stránku aj export. Oprávnenia vynucuje RLS (maklér vidí len svoje). */
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchAll } from '@/lib/crm/fetch-all';
import type { MandateFilters } from '@/lib/crm/listing';

type One<T> = T | T[] | null;
const first = <T,>(v: One<T>): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

export interface MandateListRow {
  id: string; caseNo: number; title: string; status: string; propertyType: string | null; transaction: string;
  address: string | null; askingPrice: number | null; brokerId: string; branchId: string | null; gross: number | null;
  createdAt: string; updatedAt: string; photoPath: string | null;
}

interface Raw {
  id: string; case_no: number; title: string; status: string; property_type: string | null; transaction: string; address: string | null;
  asking_price: number | null; broker_id: string; branch_id: string | null; created_at: string; updated_at: string;
  commission: One<{ gross: number }>;
  listing: One<{ photos: { storage_path: string; position: number }[] | null }>;
}

export async function loadMandateList(
  supa: SupabaseClient, f: MandateFilters, meId: string, opts: { all?: boolean; photos?: boolean } = {},
): Promise<{ rows: MandateListRow[]; total: number; error: boolean }> {
  const photos = opts.photos === false ? '' : ', listing:crm_listings(photos:crm_listing_photos(storage_path, position))';
  const base = () => {
  let q = supa
    .from('mandates')
    .select(`id, case_no, title, status, property_type, transaction, address, asking_price, broker_id, branch_id, created_at, updated_at, commission:deal_commissions(gross)${photos}`, { count: 'exact' })
    .order('created_at', { ascending: false })
    .order('id');
  if (f.stav !== 'vsetky') q = q.eq('status', f.stav);
  if (f.mine) q = q.eq('broker_id', meId);
  if (f.makler) q = q.eq('broker_id', f.makler);
  if (f.pobocka) q = q.eq('branch_id', f.pobocka);
  if (f.q) q = q.or(`title.ilike.%${f.q}%,address.ilike.%${f.q}%,lv_no.ilike.%${f.q}%`);
  return q;
  };
  let data: unknown[] | null; let count: number | null = null; let error: unknown;
  if (opts.all) {
    // Export: všetky riadky po stránkach (PostgREST vráti najviac 1 000 naraz).
    const all = await fetchAll(() => base()); data = all.data; error = all.error;
  } else {
    const r = await base().range((f.p - 1) * f.n, f.p * f.n - 1); data = r.data; count = r.count; error = r.error;
  }
  const rows = ((data ?? []) as unknown as Raw[]).map<MandateListRow>((r) => {
    const ph = first(r.listing)?.photos ?? [];
    const top = [...ph].sort((a, b) => a.position - b.position)[0];
    return {
      id: r.id, caseNo: r.case_no, title: r.title, status: r.status, propertyType: r.property_type, transaction: r.transaction, address: r.address,
      askingPrice: r.asking_price == null ? null : Number(r.asking_price), brokerId: r.broker_id, branchId: r.branch_id,
      gross: first(r.commission)?.gross == null ? null : Number(first(r.commission)!.gross), createdAt: r.created_at, updatedAt: r.updated_at,
      photoPath: top?.storage_path ?? null,
    };
  });
  return { rows, total: count ?? rows.length, error: Boolean(error) };
}
