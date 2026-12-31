import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchAll } from './fetch-all';
import { buildNameMasker, clientLabel, type MaskResult } from './client-names';

/** Maskovač mien klientov, ktorých používateľ v Rozii vidí (maklér svojich, admin všetkých). Pri chybe načítania vráti maskovač bez zmeny. */
export async function loadNameMasker(supa: SupabaseClient): Promise<(text: string) => MaskResult> {
  const [clients, mandates] = await Promise.all([
    fetchAll(() => supa.from('clients').select('id, full_name').is('anonymized_at', null).order('id'), 20_000),
    fetchAll(() => supa.from('mandates').select('client_id, title').eq('status', 'aktivny').is('anonymized_at', null).order('created_at', { ascending: false }).order('id'), 20_000),
  ]);
  const cl = clients.data as unknown as { id: string; full_name: string }[];
  const mt = mandates.data as unknown as { client_id: string; title: string }[];
  // Názvy náborov môžu obsahovať meno klienta, preto sa najprv samy zamaskujú.
  const first = buildNameMasker(cl.map((c) => ({ full_name: c.full_name, label: '[klient]' })));
  const titleOf = new Map<string, string>();
  for (const m of mt) if (!titleOf.has(m.client_id)) titleOf.set(m.client_id, first(m.title).text);
  return buildNameMasker(cl.map((c) => ({ full_name: c.full_name, label: clientLabel(titleOf.get(c.id) ?? null) })));
}
