import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Ad } from './ads';
import { parseStoredLv } from './lv-stored';
import { locations } from './nehnutelnosti-feed';
import { guessStreet, partNamed, townsNamed } from './nehnutelnosti-locations';
import { suggestFrom, type Places, type Sources, type Suggestion } from './nehnutelnosti-suggest';
import type { WorksheetData } from './worksheets';

export const places: Places = { ...locations, townsNamed, partNamed, streetNamed: guessStreet };

/**
 * Návrhy pre inzeráty: k inzerátu s náborom sa doplní pracovný list, LV a vlastníci. RLS pustí makléra len k jeho náborom.
 * Keď sa niektorý zdroj nenačíta, návrh sa urobí zo zvyšku (nič sa neukladá).
 */
export async function loadSuggestions(supa: SupabaseClient, ads: Ad[]): Promise<Map<string, Suggestion>> {
  const ids = [...new Set(ads.map((a) => a.mandate_id).filter((x): x is string => x != null))];
  const [mandates, sheets, lvs, owners] = ids.length === 0 ? [null, null, null, null] : await Promise.all([
    supa.from('mandates').select('id, address').in('id', ids),
    supa.from('mandate_worksheets').select('mandate_id, kind, data').in('mandate_id', ids),
    supa.from('mandate_lv').select('mandate_id, data').in('mandate_id', ids),
    supa.from('mandate_owners').select('mandate_id, full_name').in('mandate_id', ids),
  ]);
  const of = <T extends { mandate_id: string }>(r: { data: unknown } | null, id: string): T[] => ((r?.data ?? []) as T[]).filter((x) => x.mandate_id === id);
  return new Map(ads.map((ad) => {
    const m = ad.mandate_id;
    const src: Sources = m == null ? { ad } : {
      ad,
      address: ((mandates?.data ?? []) as { id: string; address: string | null }[]).find((x) => x.id === m)?.address ?? null,
      // Pracovný list iného typu nehnuteľnosti má iné polia, preto sa berie len ten, ktorý sedí s inzerátom.
      worksheet: of<{ mandate_id: string; kind: string; data: WorksheetData }>(sheets, m).find((x) => x.kind === ad.property_type)?.data ?? null,
      lv: parseStoredLv(of<{ mandate_id: string; data: unknown }>(lvs, m)[0]?.data ?? null),
      owners: of<{ mandate_id: string; full_name: string }>(owners, m).map((x) => x.full_name),
    };
    return [ad.id, suggestFrom(src, places)];
  }));
}
