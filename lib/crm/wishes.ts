/**
 * Čo klient hľadá (migrácia 0046) a párovanie s aktívnymi inzerátmi (crm_listings). Čisté funkcie, aby sa dali testovať.
 * Párovanie je jednoduché pravidlo: všetko, čo je v kritériu vyplnené, musí platiť. Prázdne kritérium nič neobmedzuje.
 */
export interface Wish {
  id: string; transaction: string; property_type: string | null; localities: string[];
  price_min: number | null; price_max: number | null; area_min: number | null; rooms_min: number | null;
}

export interface OfferRow {
  id: string; title: string; transaction: string; property_type: string | null; locality: string | null;
  price: number | null; price_on_request: boolean; area_m2: number | null; rooms: number | null;
}

/** Obec bez diakritiky a veľkých písmen, aby sa „Ružomberok“ a „ruzomberok“ zhodovali. */
export const normPlace = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

export function matchesWish(w: Wish, o: OfferRow): boolean {
  if (w.transaction !== o.transaction) return false;
  if (w.property_type && w.property_type !== o.property_type) return false;
  if (w.localities.length > 0) {
    const place = normPlace(o.locality ?? '');
    if (!place || !w.localities.some((l) => { const n = normPlace(l); return n !== '' && (place === n || place.includes(n)); })) return false;
  }
  if (w.price_min !== null || w.price_max !== null) {
    if (o.price_on_request || o.price === null) return false;
    if (w.price_min !== null && o.price < w.price_min) return false;
    if (w.price_max !== null && o.price > w.price_max) return false;
  }
  if (w.area_min !== null && (o.area_m2 === null || o.area_m2 < w.area_min)) return false;
  if (w.rooms_min !== null && (o.rooms === null || o.rooms < w.rooms_min)) return false;
  return true;
}

/** Ponuky, ktoré zodpovedajú aspoň jednému kritériu, od najlacnejšej (bez ceny nakoniec). Každá ponuka najviac raz. */
export function matchOffers(wishes: Wish[], offers: OfferRow[], limit = 20, sent: ReadonlySet<string> = new Set()): OfferRow[] {
  const hit = offers.filter((o) => wishes.some((w) => matchesWish(w, o)));
  // Ešte neodoslané ponuky najprv, v rámci skupiny od najlacnejšej.
  hit.sort((a, b) => Number(sent.has(a.id)) - Number(sent.has(b.id)) || (a.price ?? Infinity) - (b.price ?? Infinity) || a.title.localeCompare(b.title, 'sk'));
  return hit.slice(0, limit);
}

const TYPE_LABEL: Record<string, string> = { byty: 'Byt', domy: 'Dom', pozemky: 'Pozemok', komercnepriestory: 'Komerčný priestor', stavby: 'Stavba' };
const money = (n: number) => new Intl.NumberFormat('sk-SK', { maximumFractionDigits: 0 }).format(n).replace(/[\u00a0\u202f]/g, ' ');

/** Krátky popis kritéria pre zoznam, napr. „Predaj · Byt · Ružomberok · do 150 000 € · od 50 m² · od 2 izieb“. */
export function describeWish(w: Wish): string {
  const parts = [w.transaction === 'prenajom' ? 'Prenájom' : 'Predaj', w.property_type ? (TYPE_LABEL[w.property_type] ?? w.property_type) : 'Akýkoľvek typ'];
  if (w.localities.length > 0) parts.push(w.localities.join(', '));
  if (w.price_min !== null && w.price_max !== null) parts.push(`${money(w.price_min)} až ${money(w.price_max)} €`);
  else if (w.price_max !== null) parts.push(`do ${money(w.price_max)} €`);
  else if (w.price_min !== null) parts.push(`od ${money(w.price_min)} €`);
  if (w.area_min !== null) parts.push(`od ${money(w.area_min)} m²`);
  if (w.rooms_min !== null) parts.push(`od ${w.rooms_min} izieb`);
  return parts.join(' · ');
}

const num = (raw: string): number | null | undefined => {
  const v = raw.trim().replace(/\s/g, '').replace(',', '.');
  if (!v) return null;
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(v)) return undefined;
  return Number(v);
};

export interface WishInput {
  transaction: string; type: string; localities: string[]; priceMin: number | null; priceMax: number | null; areaMin: number | null; roomsMin: number | null;
}

/** Hodnoty z formulára → vstup pre save_client_wish alebo chyba. Obce oddelené čiarkou. */
export function parseWishForm(f: Record<string, string>): WishInput | { error: string } {
  const read = (k: string): number | null | undefined => num(f[k] ?? '');
  const priceMin = read('price_min'), priceMax = read('price_max'), areaMin = read('area_min'), roomsMin = read('rooms_min');
  if ([priceMin, priceMax, areaMin, roomsMin].some((v) => v === undefined)) return { error: 'Cena, plocha a izby musia byť čísla.' };
  const localities = (f.localities ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (localities.length > 5) return { error: 'Najviac 5 obcí.' };
  if (localities.some((l) => l.length > 80)) return { error: 'Názov obce je príliš dlhý.' };
  return { transaction: f.transaction === 'prenajom' ? 'prenajom' : 'predaj', type: f.type ?? '', localities, priceMin: priceMin ?? null, priceMax: priceMax ?? null, areaMin: areaMin ?? null, roomsMin: roomsMin ?? null };
}
