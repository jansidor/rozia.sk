import 'server-only';
import { fetchAll } from './fetch-all';
import { createClient } from '@supabase/supabase-js';
import type { OfferRow } from './wishes';
import { FRESH_MS, freshPairs, groupByOwner, type ListingRow, type WishRow } from './match';
import { matchPush } from './push-payload';
import { pushTo } from './push';

/**
 * Nová zhoda: ponuka, ktorá sa hodí k tomu, čo klient hľadá (client_wishes, 0046), upozorní makléra klienta (zvonček + telefón).
 * Beží po dennej kontrole ponuky a po aktivovaní inzerátu. Dvojica (kritérium, inzerát) sa oznámi najviac raz (wish_match_notified).
 * Upozorní sa len na ponuku, ktorá sa zmenila po vzniku kritéria a nie je staršia ako 3 dni, aby nový záznam kritéria nezaplavil
 * makléra celou existujúcou ponukou.
 */
interface DbWish { id: string; client_id: string; created_at: string; transaction: string; property_type: string | null; localities: string[]; price_min: number | null; price_max: number | null; area_min: number | null; rooms_min: number | null; client: { owner_id: string | null; anonymized_at: string | null } | { owner_id: string | null; anonymized_at: string | null }[] | null }

/** Vráti počet upozornených maklér-inzerát dvojíc. Nikdy nevyhodí chybu. */
export async function notifyMatches(): Promise<number> {
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) return 0;
    const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const since = new Date(Date.now() - FRESH_MS).toISOString();
    const { data: ls } = await db.from('crm_listings')
      .select('id, title, transaction, property_type, locality, price, price_on_request, area_m2, rooms, updated_at').eq('status', 'aktivny').gte('updated_at', since).limit(200);
    const listings = ((ls ?? []) as unknown as (OfferRow & { updated_at: string })[]).map((l): ListingRow => ({ ...l, updatedAt: l.updated_at }));
    if (listings.length === 0) return 0;
    const { data: ws } = await fetchAll(() => db.from('client_wishes')
      .select('id, client_id, created_at, transaction, property_type, localities, price_min, price_max, area_min, rooms_min, client:clients(owner_id, anonymized_at)').order('id'));
    const wishes: WishRow[] = [];
    for (const w of (ws ?? []) as unknown as DbWish[]) {
      const c = Array.isArray(w.client) ? w.client[0] : w.client;
      if (!c?.owner_id || c.anonymized_at) continue;
      wishes.push({ id: w.id, clientId: w.client_id, createdAt: w.created_at, ownerId: c.owner_id, transaction: w.transaction, property_type: w.property_type, localities: w.localities ?? [], price_min: w.price_min, price_max: w.price_max, area_min: w.area_min, rooms_min: w.rooms_min });
    }
    if (wishes.length === 0) return 0;
    const { data: ds } = await fetchAll(() => db.from('wish_match_notified').select('wish_id, listing_id').in('listing_id', listings.map((l) => l.id)).order('wish_id').order('listing_id'));
    const done = new Set(((ds ?? []) as { wish_id: string; listing_id: string }[]).map((d) => `${d.wish_id}|${d.listing_id}`));
    const pairs = freshPairs(wishes, listings, done);
    if (pairs.length === 0) return 0;
    // Zápis dvojíc je zároveň zámok proti dvojitému odoslaniu: oznámi sa len to, čo sa naozaj zapísalo.
    const { data: ins, error } = await db.from('wish_match_notified')
      .upsert(pairs.map((p) => ({ wish_id: p.wish.id, listing_id: p.listing.id })), { onConflict: 'wish_id,listing_id', ignoreDuplicates: true }).select('wish_id, listing_id');
    if (error || !ins) return 0;
    const written = new Set((ins as { wish_id: string; listing_id: string }[]).map((d) => `${d.wish_id}|${d.listing_id}`));
    const groups = groupByOwner(pairs.filter((p) => written.has(`${p.wish.id}|${p.listing.id}`)));
    for (const g of groups) {
      const payload = matchPush(g.listing.id, g.listing.title, g.clients);
      await db.from('notifications').insert({
        staff_id: g.ownerId, kind: 'zhoda', link: payload.url,
        title: `Nová ponuka „${g.listing.title.slice(0, 120)}“ sa hodí ${g.clients === 1 ? '1 klientovi' : `${g.clients} klientom`}`.slice(0, 200),
      });
      await pushTo('match', { staffIds: [g.ownerId] }, payload);
    }
    return groups.length;
  } catch {
    console.error('[match] upozornenie na zhodu zlyhalo');
    return 0;
  }
}
