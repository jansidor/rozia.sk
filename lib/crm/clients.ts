/**
 * Modul Klienti (migrácia 0027). Prístup rieši databáza: maklér vidí svojich klientov, admin všetkých.
 * Nikdy sa nezobrazuje rodné číslo, dátum narodenia ani číslo dokladu.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchAll } from '@/lib/crm/fetch-all';
import { cleanSearch } from '@/lib/crm/listing';

export type ClientView = 'vsetci' | 'moji' | 'nepridelenia';

export const CLIENT_VIEWS: { value: ClientView; label: string; adminOnly: boolean }[] = [
  { value: 'vsetci', label: 'Všetci', adminOnly: false },
  { value: 'moji', label: 'Moji', adminOnly: true },
  { value: 'nepridelenia', label: 'Nepridelení', adminOnly: true },
];

export const CLIENT_PAGE_SIZES = [10, 25, 50, 100] as const;

export interface ClientFilters { q: string; view: ClientView; n: number; p: number }

/** Maklér má vždy „Všetci“ (a to sú len jeho klienti), preto sa jeho výber pohľadu ignoruje. */
export function parseClientFilters(sp: { q?: string; zobrazenie?: string; n?: string; p?: string }, isAdmin: boolean): ClientFilters {
  const wanted = CLIENT_VIEWS.find((v) => v.value === sp.zobrazenie);
  const view: ClientView = isAdmin && wanted ? wanted.value : 'vsetci';
  const n = Number(sp.n);
  const p = Number(sp.p);
  return {
    q: cleanSearch(sp.q), view,
    n: (CLIENT_PAGE_SIZES as readonly number[]).includes(n) ? n : 10,
    p: Number.isInteger(p) && p >= 1 && p <= 10_000 ? p : 1,
  };
}

export function clientsHref(f: ClientFilters, patch: Partial<ClientFilters>, base = '/crm/klienti/'): string {
  const x = { ...f, ...patch };
  const p = new URLSearchParams();
  if (x.view !== 'vsetci') p.set('zobrazenie', x.view);
  if (x.q) p.set('q', x.q);
  if (x.n !== 10) p.set('n', String(x.n));
  if (x.p !== 1) p.set('p', String(x.p));
  const qs = p.toString();
  return qs ? `${base}?${qs}` : base;
}

/** Zoznam klientov podľa filtra (RLS: maklér len svojich). Bez range sa berie najviac 5000 riadkov (export). */
export interface ClientRow {
  id: string; full_name: string; phone: string | null; email: string | null; owner_id: string | null; source: string;
  is_company: boolean | null; company_name: string | null; created_at: string; mandates: { count: number }[] | null;
}
export async function loadClients(supa: SupabaseClient, f: ClientFilters, meId: string, page?: { from: number; to: number }) {
  const base = () => {
  let query = supa
    .from('clients')
    .select('id, full_name, phone, email, owner_id, source, is_company, company_name, created_at, mandates(count)', { count: 'exact' })
    .is('anonymized_at', null)
    .eq('is_placeholder', false)
    .order('full_name', { ascending: true })
    .order('id', { ascending: true });
  if (f.view === 'moji') query = query.eq('owner_id', meId);
  if (f.view === 'nepridelenia') query = query.is('owner_id', null);
  if (f.q) {
    const like = `%${f.q}%`;
    query = query.or(`full_name.ilike.${like},phone.ilike.${like},email.ilike.${like},company_name.ilike.${like}`);
  }
  return query;
  };
  if (page) {
    const { data, error, count } = await base().range(page.from, page.to);
    return { rows: (data ?? []) as unknown as ClientRow[], total: count ?? 0, error: Boolean(error) };
  }
  // Export: všetky riadky po stránkach (PostgREST vráti najviac 1 000 naraz).
  const all = await fetchAll(() => base());
  return { rows: all.data as unknown as ClientRow[], total: all.data.length, error: Boolean(all.error) };
}

export const CLIENT_SOURCE_LABEL: Record<string, string> = {
  rozia: 'Z Rozie',
  nacenime: 'Z kalkulačky nacenime.sk',
  'najbyvanie-import': 'Import z crm2',
  manual: 'Zadaný ručne',
  'csv-import': 'Import z CSV',
};
export const clientSource = (s: string | null | undefined): string => (s && CLIENT_SOURCE_LABEL[s]) || 'Iný zdroj';

/** Údaje na zobrazenie: firma namiesto mena, ak ide o firmu. */
export function clientDisplayName(c: { full_name: string; is_company?: boolean | null; company_name?: string | null }): string {
  return c.is_company && c.company_name ? `${c.company_name} (${c.full_name})` : c.full_name;
}
