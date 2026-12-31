/**
 * Hosťovaný PostgREST (Supabase) vráti najviac 1 000 riadkov na požiadavku, nech je `.limit()` akékoľvek. Zoznam, ktorý má byť úplný
 * (export, súčty, maskovanie mien), preto treba čítať po stránkach. `build` vytvorí dotaz zakaždým nanovo a MUSÍ mať stabilné
 * poradie (unikátny stĺpec ako posledný `.order`), inak by sa riadky medzi stránkami mohli opakovať alebo strácať.
 */
export const PAGE = 1000;

interface Pageable<T> { range(from: number, to: number): PromiseLike<{ data: T[] | null; error: { message: string } | null }> }

export async function fetchAll<T>(build: () => Pageable<T>, max = 50_000): Promise<{ data: T[]; error: { message: string } | null }> {
  const out: T[] = [];
  for (let from = 0; from < max; from += PAGE) {
    const { data, error } = await build().range(from, from + PAGE - 1);
    if (error) return { data: out, error };
    const rows = data ?? [];
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return { data: out, error: null };
}
