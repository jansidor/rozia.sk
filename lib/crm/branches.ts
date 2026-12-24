/** Zoznam Pobočky (admin): filtrovanie a odkazy ako v zozname Používatelia. Čistá logika, aby sa dala testovať. */
import { cleanSearch } from '@/lib/crm/listing';

export interface BranchRow {
  id: string; name: string; city: string; street: string | null; zip: string | null; phone: string | null; email: string | null; active: boolean;
}

export const BRANCH_PAGE_SIZES = [10, 25, 50] as const;
export interface BranchFilters { stav: '' | 'aktivna' | 'neaktivna'; q: string; n: number; p: number }

export function parseBranchFilters(sp: { stav?: string; q?: string; n?: string; p?: string }): BranchFilters {
  const n = Number(sp.n);
  const p = Math.floor(Number(sp.p));
  return {
    stav: sp.stav === 'aktivna' || sp.stav === 'neaktivna' ? sp.stav : '',
    q: cleanSearch(sp.q),
    n: (BRANCH_PAGE_SIZES as readonly number[]).includes(n) ? n : 10,
    p: Number.isFinite(p) && p > 0 ? p : 1,
  };
}

/** Adresa na jeden riadok: „Ulica, Mesto, PSČ“; prázdne časti sa vynechajú (ulica sa nevymýšľa). */
export const branchAddress = (b: Pick<BranchRow, 'street' | 'city' | 'zip'>): string => [b.street, b.city, b.zip].filter(Boolean).join(', ');

export function filterBranches(rows: BranchRow[], f: BranchFilters): BranchRow[] {
  const q = f.q.toLocaleLowerCase('sk');
  return rows.filter((b) => {
    if (f.stav === 'aktivna' && !b.active) return false;
    if (f.stav === 'neaktivna' && b.active) return false;
    return !q || [b.name, branchAddress(b), b.phone, b.email].some((x) => (x ?? '').toLocaleLowerCase('sk').includes(q));
  });
}

export function branchesHref(f: BranchFilters, patch: Partial<BranchFilters> = {}, base = '/crm/pobocky/'): string {
  const m = { ...f, ...patch };
  const qs = new URLSearchParams();
  if (m.stav) qs.set('stav', m.stav);
  if (m.q) qs.set('q', m.q);
  if (m.n !== 10) qs.set('n', String(m.n));
  if (m.p > 1) qs.set('p', String(m.p));
  const s = qs.toString();
  return s ? `${base}?${s}` : base;
}
