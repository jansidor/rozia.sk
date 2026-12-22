import { describe, expect, it } from 'vitest';
import { buildOfferMail, offerLine, safeUrl, sendOfferMail, type OfferMailItem } from '../lib/crm/offer-mail';
import { matchOffers, type OfferRow, type Wish } from '../lib/crm/wishes';

const item = (o: Partial<OfferMailItem> = {}): OfferMailItem => ({ title: '3-izbový byt', locality: 'Ružomberok', price: 129000, price_on_request: false, area_m2: 68, rooms: 3, url: 'https://www.realitynb.sk/detail/1/x/', ...o });

describe('e-mail s výberom ponúk', () => {
  it('riadok ponuky obsahuje obec, plochu, izby a cenu', () => {
    expect(offerLine(item())).toBe('3-izbový byt (Ružomberok, 68 m², 3 izby, 129 000 €)');
    expect(offerLine(item({ price: null, price_on_request: true }))).toContain('cena dohodou');
  });
  it('povolí len https odkazy', () => {
    expect(safeUrl('https://a.sk/x')).toBe('https://a.sk/x');
    expect(safeUrl('javascript:alert(1)')).toBeNull();
    expect(safeUrl('http://a.sk')).toBeNull();
    expect(safeUrl(null)).toBeNull();
  });
  it('html je escapované a zlé mená neprerazia', () => {
    const m = buildOfferMail('<b>X</b>\nY', 'Ján <i>M</i>', [item({ title: '<script>alert(1)</script>' })]);
    expect(m.html).not.toContain('<script>');
    expect(m.html).not.toContain('<b>X');
    expect(m.text).toContain('S pozdravom');
    expect(m.subject).toBe('Ponuka podľa vašich požiadaviek');
  });
  it('predmet pri viacerých ponukách a odkaz v texte', () => {
    const m = buildOfferMail('Jana', 'Ján', [item(), item({ url: null })]);
    expect(m.subject).toBe('Ponuky podľa vašich požiadaviek (2)');
    expect(m.text).toContain('https://www.realitynb.sk/detail/1/x/');
    expect(m.text).toContain('Dobrý deň, Jana,');
  });
  it('bez kľúča, s nezmyslom alebo príliš veľa ponukami sa nič neodošle', async () => {
    delete process.env.RESEND_API_KEY;
    expect(await sendOfferMail('a@b.sk', 'm@b.sk', 'A', 'M', [item()])).toBe(false);
    process.env.RESEND_API_KEY = 'x';
    expect(await sendOfferMail('nie-mail', 'm@b.sk', 'A', 'M', [item()])).toBe(false);
    expect(await sendOfferMail('a@b.sk', 'm@b.sk', 'A', 'M', [])).toBe(false);
    expect(await sendOfferMail('a@b.sk', 'm@b.sk', 'A', 'M', Array.from({ length: 11 }, () => item()))).toBe(false);
    delete process.env.RESEND_API_KEY;
  });
});

describe('poradie zhodných ponúk', () => {
  const wish: Wish = { id: 'w', transaction: 'predaj', property_type: null, localities: [], price_min: null, price_max: null, area_min: null, rooms_min: null };
  const o = (id: string, price: number): OfferRow => ({ id, title: id, transaction: 'predaj', property_type: 'byty', locality: 'X', price, price_on_request: false, area_m2: 50, rooms: 2 });
  it('odoslané idú nakoniec, inak od najlacnejšej', () => {
    const res = matchOffers([wish], [o('a', 100), o('b', 50), o('c', 70)], 20, new Set(['b']));
    expect(res.map((r) => r.id)).toEqual(['c', 'a', 'b']);
  });
});
