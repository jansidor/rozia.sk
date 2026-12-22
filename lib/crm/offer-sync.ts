import { MAX_PHOTOS } from './ads';
import { OFFER_ORIGIN, parseOfferDetail, parseWebOffer, type OfferDetail, type WebOfferItem } from './web-offer';

/**
 * Denná kontrola ponuky na webe kancelárie: nové ponuky načíta aj s fotkami, pri známych odovzdá databáze stav a cenu z webu.
 * Čo je zmena a koho upozorniť, rozhoduje databáza (sync_web_listings, migrácia 0043). Údaje inzerátov sa samy neprepisujú.
 */
export interface KnownListing { id: string; sourceId: string; status: string; webStatus: string | null; brokerId: string | null; photos: number }
export interface SyncItem { id: string; status: string; price?: number | null; on_request?: boolean }
export interface OfferSyncDeps {
  html: (path: string) => Promise<string | null>;
  known: () => Promise<KnownListing[]>;
  /** Založí inzerát; null = už existuje. */
  insert: (item: WebOfferItem, url: string, detail: OfferDetail) => Promise<string | null>;
  /** Stiahne, zmenší a uloží jednu fotku. */
  photo: (listingId: string, path: string, position: number) => Promise<boolean>;
  sync: (items: SyncItem[], complete: boolean, added: number) => Promise<{ checked: number; changed: number }>;
  /** Či ostáva čas na ďalšiu novú ponuku; nenačítané prídu na rad pri ďalšej kontrole. */
  timeLeft: () => boolean;
}

const offered = (s: string | null) => s === 'aktivny' || s === 'rezervovany';

/** Spracuje položky najviac po `n` naraz. */
async function pool<T>(items: T[], n: number, work: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  await Promise.all(Array.from({ length: n }, async () => { for (let i = queue.shift(); i !== undefined; i = queue.shift()) await work(i); }));
}

export async function syncOffer(d: OfferSyncDeps): Promise<Record<string, unknown>> {
  const html = await d.html('/');
  const web = html ? parseWebOffer(html) : [];
  const active = web.filter((i) => i.status !== 'predany');
  if (active.length === 0) throw new Error('offer unreachable');
  const known = new Map((await d.known()).map((k) => [k.sourceId, k]));

  const detail = async (i: WebOfferItem): Promise<OfferDetail | null> => {
    const page = await d.html(i.path);
    return page ? parseOfferDetail(page, i) : null;
  };

  // Aj ponuky, ktoré Rozia ešte nepozná (cenu majú z načítania): inak by sa práve založený inzerát označil ako zmiznutý z webu.
  const items: SyncItem[] = web.filter((i) => i.status === 'predany' || !known.has(i.sourceId)).map((i) => ({ id: i.sourceId, status: i.status }));
  let unread = 0;
  await pool(active.filter((i) => known.has(i.sourceId)), 4, async (i) => {
    const data = (await detail(i))?.data;
    if (!data) unread += 1;
    const priced = data && (data.price != null || data.price_on_request);
    items.push({ id: i.sourceId, status: i.status, ...(priced ? { price: data.price, on_request: data.price_on_request } : {}) });
  });

  // Nové ponuky a tie, pri ktorých sa predošlé načítanie prerušilo pred prvou fotkou.
  let added = 0;
  let photosMissing = 0;
  let postponed = 0;
  for (const i of active) {
    const k = known.get(i.sourceId);
    if (k && (k.photos > 0 || k.brokerId || !offered(k.status))) continue;
    if (!d.timeLeft()) { postponed += 1; continue; }
    const det = await detail(i);
    if (!det) { unread += 1; continue; }
    const id = k ? k.id : await d.insert(i, `${OFFER_ORIGIN}${i.path}`, det);
    if (!id) continue;
    if (!k) added += 1;
    await pool(det.photos.slice(0, MAX_PHOTOS).map((path, n) => ({ path, position: n + 1 })), 3, async (p) => {
      if (!(await d.photo(id, p.path, p.position))) photosMissing += 1;
    });
  }

  // Poistka: ak web zrazu ukazuje menej než polovicu známej ponuky, ide skôr o chybu stránky, nie o hromadné stiahnutie.
  const before = [...known.values()].filter((k) => offered(k.webStatus ?? k.status)).length;
  const complete = active.length * 2 >= before;
  const result = await d.sync(items, complete, added);
  return { offered: active.length, added, postponed, unread, photos_missing: photosMissing, complete, ...result };
}
