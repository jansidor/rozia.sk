/**
 * Modul Klienti (migrácia 0027). Prístup rieši databáza: maklér vidí svojich klientov, admin všetkých.
 * Nikdy sa nezobrazuje rodné číslo, dátum narodenia ani číslo dokladu.
 */
import { cleanSearch } from '@/lib/crm/listing';

export type ClientView = 'vsetci' | 'moji' | 'nepridelenia';

export const CLIENT_VIEWS: { value: ClientView; label: string; adminOnly: boolean }[] = [
  { value: 'vsetci', label: 'Všetci', adminOnly: false },
  { value: 'moji', label: 'Moji', adminOnly: true },
  { value: 'nepridelenia', label: 'Nepridelení', adminOnly: true },
];

export interface ClientFilters { q: string; view: ClientView }

/** Maklér má vždy „Všetci“ (a to sú len jeho klienti), preto sa jeho výber pohľadu ignoruje. */
export function parseClientFilters(sp: { q?: string; zobrazenie?: string }, isAdmin: boolean): ClientFilters {
  const wanted = CLIENT_VIEWS.find((v) => v.value === sp.zobrazenie);
  const view: ClientView = isAdmin && wanted ? wanted.value : 'vsetci';
  return { q: cleanSearch(sp.q), view };
}

export function clientsHref(f: ClientFilters, patch: Partial<ClientFilters>): string {
  const n = { ...f, ...patch };
  const p = new URLSearchParams();
  if (n.view !== 'vsetci') p.set('zobrazenie', n.view);
  if (n.q) p.set('q', n.q);
  const qs = p.toString();
  return qs ? `/crm/klienti/?${qs}` : '/crm/klienti/';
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
