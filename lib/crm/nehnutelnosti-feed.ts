import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AD_COLUMNS } from './ads';
import { cityParts, streetsOf, townById } from './nehnutelnosti-locations';
import { photoSignature } from './nehnutelnosti-key';
import type { FeedRow, LocationLookup, NehAd, NehBranch, NehBroker, NehPhoto, PhotoUrl } from './nehnutelnosti';
import { site } from '@/lib/site';

export const locations: LocationLookup = { town: townById, parts: cityParts, streets: streetsOf };

/** Makléra a jeho pobočku vidí cez RLS jeho vlastník a admin; servisný klient všetko. staff_profiles má na staff dva odkazy, preto názov väzby. */
export const NEH_SELECT = `${AD_COLUMNS}, nehnutelnosti, photos:crm_listing_photos(id, position, created_at, is_ai, is_visual), broker:staff(id, full_name, email, branch:branches(id, name, city, street, zip, phone, email), profile:staff_profiles!staff_profiles_staff_id_fkey(phone)), portals:crm_listing_portals(portal, state, exported_at, confirmed_at)`;

type Nested<T> = T | T[] | null;
const first = <T,>(v: Nested<T> | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));
export interface NehRaw extends NehAd {
  photos: (NehPhoto & { position: number; created_at: string })[];
  broker: Nested<{ id: string; full_name: string; email: string | null; branch: Nested<NehBranch>; profile: Nested<{ phone: string | null }> }>;
  portals: { portal: string; state: string; exported_at: string | null; confirmed_at: string | null }[];
}
export function toFeedRow(raw: NehRaw): FeedRow {
  const b = first(raw.broker);
  const broker: NehBroker | null = b && { id: b.id, full_name: b.full_name, email: b.email, phone: first(b.profile)?.phone ?? null, branch: first(b.branch) };
  const photos = [...raw.photos].sort((x, y) => x.position - y.position || x.created_at.localeCompare(y.created_at)).slice(0, 30);
  return { ad: raw, photos, broker };
}
export const nehPortal = (raw: Pick<NehRaw, 'portals'>) => raw.portals.find((p) => p.portal === 'nehnutelnosti') ?? null;

/**
 * Do súboru ide len inzerát v ponuke, ktorého zverejnenie maklér potvrdil. Inzerát vložený na portál ručne (zverejnený bez odovzdania)
 * sa vynechá, inak by tam bol dvakrát.
 */
export const inFeed = (raw: Pick<NehRaw, 'status' | 'portals'>): boolean => {
  const p = nehPortal(raw);
  return (raw.status === 'aktivny' || raw.status === 'rezervovany') && p != null && (p.state === 'caka' || (p.state === 'zverejneny' && p.exported_at != null));
};

/** Inzeráty v ponuke. Chyba čítania sa vyhodí: prázdny súbor by portálu povedal, že má celú ponuku zmazať. */
export async function loadNehRows(supa: SupabaseClient): Promise<NehRaw[]> {
  const out: NehRaw[] = [];
  for (let from = 0; ; from += 200) {
    const { data, error } = await supa.from('crm_listings').select(NEH_SELECT).in('status', ['aktivny', 'rezervovany']).order('created_at').order('id').range(from, from + 199);
    if (error || !data) throw new Error(error?.message ?? 'čítanie inzerátov');
    out.push(...(data as unknown as NehRaw[]));
    if (data.length < 200) return out;
  }
}

export const photoUrlFor = (key: string | null): PhotoUrl => (p) => `${site.url}/api/export/foto/${p.id}/${key ? photoSignature(key, p.id) : 'ukazka'}.jpg`;
