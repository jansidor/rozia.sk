import { matchesWish, type OfferRow, type Wish } from './wishes';

/**
 * Čistá časť upozornenia na novú zhodu ponuky s kritériami klienta (volá match-notify.ts). Oddelené kvôli testom.
 * Upozorní sa len na ponuku, ktorá sa zmenila po vzniku kritéria a nie je staršia ako 3 dni, aby nový záznam kritéria nezaplavil
 * makléra celou existujúcou ponukou.
 */
export const FRESH_MS = 3 * 24 * 3_600_000;

export interface WishRow extends Wish { createdAt: string; ownerId: string; clientId?: string }
export interface ListingRow extends OfferRow { updatedAt: string }

/** Dvojice (kritérium, inzerát), ktoré sa majú oznámiť. Čistá funkcia na testovanie. */
export function freshPairs(wishes: readonly WishRow[], listings: readonly ListingRow[], done: ReadonlySet<string>, now = Date.now()): { wish: WishRow; listing: ListingRow }[] {
  const out: { wish: WishRow; listing: ListingRow }[] = [];
  for (const l of listings) {
    const updated = Date.parse(l.updatedAt);
    if (!Number.isFinite(updated) || now - updated > FRESH_MS) continue;
    for (const w of wishes) {
      if (updated < Date.parse(w.createdAt) || done.has(`${w.id}|${l.id}`) || !matchesWish(w, l)) continue;
      out.push({ wish: w, listing: l });
    }
  }
  return out;
}

/** Podľa maklérov a inzerátov: koľko klientov (rôznych) sa ponuka hodí. */
export function groupByOwner(pairs: readonly { wish: WishRow; listing: ListingRow }[]): { ownerId: string; listing: ListingRow; clients: number }[] {
  const map = new Map<string, { ownerId: string; listing: ListingRow; clients: Set<string> }>();
  for (const { wish, listing } of pairs) {
    const k = `${wish.ownerId}|${listing.id}`;
    const e = map.get(k) ?? { ownerId: wish.ownerId, listing, clients: new Set<string>() };
    e.clients.add(wish.clientId ?? wish.id);
    map.set(k, e);
  }
  return [...map.values()].map((e) => ({ ownerId: e.ownerId, listing: e.listing, clients: e.clients.size }));
}

