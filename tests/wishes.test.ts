import { describe, expect, it } from 'vitest';
import { describeWish, matchOffers, matchesWish, normPlace, parseWishForm, type OfferRow, type Wish } from '../lib/crm/wishes';

const w = (o: Partial<Wish> = {}): Wish => ({ id: 'w', transaction: 'predaj', property_type: 'byty', localities: ['Ružomberok'], price_min: null, price_max: 150000, area_min: 50, rooms_min: 2, ...o });
const o = (x: Partial<OfferRow> = {}): OfferRow => ({ id: 'o', title: 'Byt', transaction: 'predaj', property_type: 'byty', locality: 'Ružomberok', price: 120000, price_on_request: false, area_m2: 62, rooms: 3, ...x });

describe('párovanie klienta s ponukou', () => {
  it('zhoda a jednotlivé dôvody nezhody', () => {
    expect(matchesWish(w(), o())).toBe(true);
    expect(matchesWish(w(), o({ transaction: 'prenajom' }))).toBe(false);
    expect(matchesWish(w(), o({ property_type: 'domy' }))).toBe(false);
    expect(matchesWish(w(), o({ locality: 'Liptovský Mikuláš' }))).toBe(false);
    expect(matchesWish(w(), o({ price: 160000 }))).toBe(false);
    expect(matchesWish(w({ price_min: 130000 }), o({ price: 120000 }))).toBe(false);
    expect(matchesWish(w(), o({ area_m2: 40 }))).toBe(false);
    expect(matchesWish(w(), o({ rooms: 1 }))).toBe(false);
  });
  it('prázdne kritériá nič neobmedzujú, chýbajúci údaj pri zadanom kritériu vyradí', () => {
    const open = w({ property_type: null, localities: [], price_max: null, area_min: null, rooms_min: null });
    expect(matchesWish(open, o({ price: null, area_m2: null, rooms: null, locality: null }))).toBe(true);
    expect(matchesWish(w(), o({ price: null }))).toBe(false);
    expect(matchesWish(w(), o({ price_on_request: true }))).toBe(false);
    expect(matchesWish(w(), o({ area_m2: null }))).toBe(false);
  });
  it('obec bez diakritiky a veľkých písmen, aj časť názvu', () => {
    expect(normPlace('  Ružomberok ')).toBe('ruzomberok');
    expect(matchesWish(w({ localities: ['ruzomberok'] }), o())).toBe(true);
    expect(matchesWish(w({ localities: ['Ružomberok'] }), o({ locality: 'Ružomberok - Podsíde' }))).toBe(true);
  });
  it('ponuky sú zoradené od najlacnejšej a bez duplicít', () => {
    const r = matchOffers([w(), w({ id: 'w2' })], [o({ id: 'a', price: 140000 }), o({ id: 'b', price: 90000 }), o({ id: 'c', price: 999999 })]);
    expect(r.map((x) => x.id)).toEqual(['b', 'a']);
  });
  it('popis kritéria', () => {
    expect(describeWish(w())).toBe('Predaj · Byt · Ružomberok · do 150 000 € · od 50 m² · od 2 izieb');
  });
  it('formulár: čísla, obce, chyby', () => {
    const ok = parseWishForm({ transaction: 'prenajom', type: 'byty', localities: 'Ružomberok, Lisková,', price_max: '1 200,5', area_min: '', rooms_min: '2' });
    expect(ok).toMatchObject({ transaction: 'prenajom', localities: ['Ružomberok', 'Lisková'], priceMax: 1200.5, areaMin: null, roomsMin: 2 });
    expect(parseWishForm({ price_max: 'veľa' })).toEqual({ error: 'Cena, plocha a izby musia byť čísla.' });
    expect(parseWishForm({ localities: 'a,b,c,d,e,f' })).toEqual({ error: 'Najviac 5 obcí.' });
  });
});
