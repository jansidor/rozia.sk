import { describe, expect, it } from 'vitest';
import { adPrice, adValues, isPortal, missingForPortal, parseAdForm, portalText, readAdForm, thumbPath, webDiff, type Ad } from '../lib/crm/ads';
import { decodeEntities, guessLocality, htmlToText, isOfferPath, isOfferPhotoPath, parseCondition, parseOfferDetail, parseOfferList } from '../lib/crm/web-offer';
import { syncOffer, type KnownListing, type SyncItem } from '../lib/crm/offer-sync';
import { navFor, sidebarFor } from '../lib/crm/nav';

const ad: Ad = {
  id: 'x', mandate_id: null, broker_id: null, source: 'rozia', source_url: null, status: 'aktivny', title: '3-izbový byt', description: 'Pekný byt.\nViac na www.realitynb.sk a https://x.sk/a',
  transaction: 'predaj', property_type: 'byty', locality: 'Ružomberok', street: 'Tajná 5', price: 120000, price_on_request: false, area_m2: 68.5, land_area_m2: null, rooms: 2.5, floor: 3,
  condition: 'povodny', energy_class: 'B', created_at: '', updated_at: '', web_status: null, web_price: null, web_price_on_request: null, web_changed_at: null,
};
const form = (over: Record<string, string> = {}) => { const v: Record<string, string> = { ...adValues(ad), ...over }; return parseAdForm(readAdForm((k) => v[k] ?? '')); };

describe('formulár inzerátu', () => {
  it('uložené hodnoty prejdú tam a späť bez zmeny', () => {
    const r = form();
    expect('data' in r && r.data).toMatchObject({ price: 120000, area_m2: 68.5, rooms: 2.5, floor: 3, energy_class: 'B', price_on_request: false });
  });
  it('slovenský zápis čísel a prázdne polia', () => {
    const r = form({ price: '129 900,50', land_area_m2: '', floor: '-1' });
    expect('data' in r && r.data).toMatchObject({ price: 129900.5, land_area_m2: null, floor: -1 });
  });
  it('zlé hodnoty pomenuje', () => {
    expect(form({ price: 'abc', rooms: '2,3' })).toEqual({ error: 'Skontrolujte: cena, počet izieb.' });
    expect(form({ title: '' })).toHaveProperty('error');
    expect(form({ property_type: 'hrad' })).toHaveProperty('error');
  });
});

describe('portály', () => {
  it('čo chýba', () => {
    expect(missingForPortal(ad, 1)).toEqual([]);
    expect(missingForPortal({ ...ad, description: null, price: null, locality: null }, 0)).toEqual(['popis', 'obec', 'cena', 'aspoň jedna fotka']);
    expect(missingForPortal({ ...ad, price: null, price_on_request: true }, 1)).toEqual([]);
  });
  it('text pre Bazoš končí firmou a IČO, bez odkazov; ulica sa neuvádza nikde', () => {
    const c = { name: 'Ján Vzor', phone: '+421 900 000 000', company: 'Firma, s. r. o.', ico: '12 345 678' };
    const bazos = portalText(ad, 'bazos', c);
    expect(bazos.endsWith('Firma, s. r. o., IČO: 12345678')).toBe(true);
    expect(bazos).not.toMatch(/www\.|https?:/);
    const other = portalText(ad, 'nehnutelnosti', c);
    expect(other).toContain('www.realitynb.sk');
    for (const t of [bazos, other]) expect(t).not.toContain('Tajná');
  });
  it('cena', () => {
    expect(adPrice(ad)).toBe('120 000 €');
    expect(adPrice({ price: 500, price_on_request: false, transaction: 'prenajom' })).toBe('500 € mesačne');
    expect(adPrice({ price: null, price_on_request: true, transaction: 'predaj' })).toBe('Cena dohodou');
  });
  it('neznámy portál (ani zdedený kľúč) neprejde', () => {
    expect(isPortal('bazos')).toBe(true);
    expect(isPortal('toString')).toBe(false);
  });
  it('náhľad', () => expect(thumbPath('a/b.jpg')).toBe('a/b-m.jpg'));
});

// Tvar HTML z www.realitynb.sk (21. 12. 2026), obsah skrátený.
const block = (id: string, cat: string, badges: string[], title: string) => `<div class="property-block all mix ${cat}  col-xl-4 col-lg-6">
  <div class="inner-box"><div class="image-box"><a href="https://www.realitynb.sk/detail/${id}/nazov-ponuky-/"><figure class="image"><img src="x.jpg" alt=""></figure>
  ${badges.map((b) => `<span class="for">${b}</span>`).join('')}</a></div>
  <div class="lower-content"><h3><a href="https://www.realitynb.sk/detail/${id}/nazov-ponuky-/">${title}</a></h3></div></div></div>\n`;
const detail = (o: { title: string; price: string; facts: string; photos?: string }) => `<div class="property-title col-lg-8 col-md-12 col-sm-12">
  <h1>${o.title}</h1></div><div class="price-column col-lg-3"><span class="title">Cena</span><div class="price">
  ${o.price} </div></div>${o.photos ?? ''}
  <div class="about-property"><ul class="property-info clearfix">${o.facts}</ul></div><div class="lower-content"><div class="property-video"></div>
  <h4>Popis</h4><p class="MsoNormal">Prv&yacute; odsek&nbsp;&ndash; &scaron;t&yacute;l.</p><p><br></p><p>Druh&yacute; <b>odsek</b></p><p></p></div></div></div>
  <div class="sidebar-side col-lg-4"><h2>Kontakt</h2></div>`;
const fact = (icon: string, t: string) => `<li><i class="la la-${icon}"></i> ${t}</li>`;

describe('ponuka z realitynb.sk', () => {
  it('zoznam: predané vynechá, rezervované rozozná aj z názvu', () => {
    const html = '<div class="row">' + block('1', 'fbyt', ['NOVINKA'], 'Byt &amp; garáž') + block('2', 'fdom', ['REZERVOVANÉ'], 'Dom') + block('3', 'fdom', ['NOVINKA'], 'REZERVOVANÉ : NA PREDAJ BUNGALOV')
      + block('4', 'fbyt', ['PREDANÉ', 'EXKLUZÍVNE'], 'Byt') + block('5', 'fbyt', ['REZERVOVANÉ'], 'Predané: APARTMÁN') + block('6', 'fpozemok', [], 'Na predaj pozemok') + block('7', 'fdom', [], 'PREDANÝ : dom');
    expect(parseOfferList(html).map((i) => [i.sourceId, i.status, i.propertyType, i.title])).toEqual([
      ['1', 'aktivny', 'byty', 'Byt & garáž'], ['2', 'rezervovany', 'domy', 'Dom'], ['3', 'rezervovany', 'domy', 'NA PREDAJ BUNGALOV'], ['6', 'aktivny', 'pozemky', 'Na predaj pozemok'],
    ]);
  });
  it('denná kontrola: nové načíta, známe len porovná, výpadok webu nič neoznačí', async () => {
    const page = detail({ title: 'Dom', price: '1.990,00 €', facts: '', photos: '<a href="https://www.realitynb.sk/foto/properties/2/full/a.jpg">' });
    const run = (list: string, known: KnownListing[], time = true) => {
      const log = { inserted: [] as string[], photos: [] as string[], items: [] as SyncItem[], complete: null as boolean | null, added: -1 };
      const done = syncOffer({
        html: async (p) => (p === '/' ? list : page), known: async () => known, timeLeft: () => time,
        insert: async (i) => { log.inserted.push(i.sourceId); return `id${i.sourceId}`; },
        photo: async (id, p) => { log.photos.push(`${id} ${p}`); return true; },
        sync: async (items, complete, added) => { Object.assign(log, { items, complete, added }); return { checked: items.length, changed: 0 }; },
      });
      return done.then((r) => ({ r, log }));
    };
    const k = (id: string, over: Partial<KnownListing> = {}): KnownListing => ({ id: `id${id}`, sourceId: id, status: 'aktivny', webStatus: 'aktivny', brokerId: 'b', photos: 3, ...over });
    const list = '<div class="row">' + block('1', 'fdom', [], 'Dom 1') + block('2', 'fdom', [], 'Dom 2') + block('3', 'fdom', ['PREDANÉ'], 'Dom 3');
    const { log } = await run(list, [k('1'), k('3')]);
    expect(log.inserted).toEqual(['2']);
    expect(log.photos).toEqual(['id2 /foto/properties/2/full/a.jpg']);
    expect(log.items).toEqual([{ id: '2', status: 'aktivny' }, { id: '3', status: 'predany' }, { id: '1', status: 'aktivny', price: 1990, on_request: false }]);
    expect(log).toMatchObject({ complete: true, added: 1 });
    expect((await run(list, [k('1')], false)).r).toMatchObject({ added: 0, postponed: 1 });
    expect((await run(list, ['1', '4', '5', '6', '7'].map((x) => k(x)))).log.complete).toBe(false);
    await expect(run('<html>údržba</html>', [k('1')])).rejects.toThrow();
  });
  it('rozdiel oproti webu', () => {
    const w: Ad = { ...ad, web_status: 'aktivny', web_price: 115000, web_price_on_request: false, web_changed_at: 'x' };
    expect(webDiff(w)).toEqual([{ label: 'Cena', crm: '120 000 €', web: '115 000 €' }]);
    expect(webDiff({ ...w, web_changed_at: null })).toEqual([]);
    expect(webDiff({ ...w, web_status: 'stiahnuty' })).toEqual([{ label: 'Stav', crm: 'Aktívny', web: 'Už nie je v ponuke' }]);
    expect(webDiff({ ...w, status: 'predany', web_status: 'stiahnuty' })).toEqual([]);
  });
  it('iná stránka dá prázdny výsledok', () => {
    expect(parseOfferList('<html><body>nič</body></html>')).toEqual([]);
    expect(parseOfferDetail('<html></html>', { sourceId: '1', propertyType: null })).toBeNull();
  });
  it('detail domu: cena, pozemok, stav, izby, popis, fotky len tejto ponuky', () => {
    const photos = ['/foto/properties/428/full/1_a b.JPG', '/foto/properties/428/full/1_a b.JPG', '/foto/properties/9/full/x.jpg'].map((p) => `<a href="https://www.realitynb.sk${p}" class="lightbox-image">`).join('');
    const r = parseOfferDetail(detail({ title: 'Rodinný dom - obec Hubová', price: '199.900,00 €', facts: fact('wrench', 'Čiastočná rekonštrukcia') + fact('bed', '3') + fact('arrows', '1076 m<sup>2</sup>'), photos }), { sourceId: '428', propertyType: 'domy' })!;
    expect(r.data).toMatchObject({ price: 199900, price_on_request: false, land_area_m2: 1076, area_m2: null, rooms: 3, condition: 'ciastocna-rekonstrukcia', locality: 'Hubová', transaction: 'predaj' });
    expect(r.data.description).toBe('Prvý odsek – štýl.\n\nDruhý odsek');
    expect(r.photos).toEqual(['/foto/properties/428/full/1_a b.JPG']);
  });
  it('dohodou, nulová cena a cena za m²', () => {
    const price = (p: string) => parseOfferDetail(detail({ title: 'Pozemok', price: p, facts: fact('arrows', '570 m2') }), { sourceId: '1', propertyType: 'pozemky' })!.data;
    expect(price('dohodou')).toMatchObject({ price: null, price_on_request: true });
    expect(price('cena v RK')).toMatchObject({ price: null, price_on_request: true });
    expect(price('0,00 €')).toMatchObject({ price: null, price_on_request: false });
    expect(price('75,00 €')).toMatchObject({ price: null, price_on_request: false, land_area_m2: 570 });
  });
  it('prenájom a desatinná plocha', () => {
    const d = parseOfferDetail(detail({ title: 'PRENÁJOM: KANCELÁRIA, RUŽOMBEROK', price: '295,00 €', facts: fact('arrows', '24.23 m2') + fact('bed', 'dve izby') }), { sourceId: '1', propertyType: 'komercnepriestory' })!.data;
    expect(d).toMatchObject({ transaction: 'prenajom', price: 295, area_m2: 24.23, rooms: null, locality: 'Ružomberok' });
  });
  it('pomocné', () => {
    expect(decodeEntities('&#269;&#x10D;&neznama;')).toBe('čč&neznama;');
    expect(htmlToText('<script>x()</script><ul><li>a</li><li>b</li></ul>')).toBe('• a\n\n• b');
    expect(parseCondition('komplet. rek.')).toBe('rekonstrukcia');
    expect(parseCondition('drevenica')).toBeNull();
    expect(guessLocality('Byt Martin-Priekopa')).toBe('Martin');
    expect(guessLocality('Priestory v centre Ružomberka – Podhora')).toBe('Ružomberok');
    expect(guessLocality('Dom v Stankovanoch')).toBe('Stankovany');
    expect(guessLocality('Byt na sídlisku')).toBeNull();
    expect(guessLocality('Dom, Liptovská Štiavnica')).toBe('Liptovská Štiavnica');
  });
  it('server sťahuje len stránky a fotky ponúk', () => {
    expect(isOfferPath('/detail/428/rodinny-dom-/')).toBe(true);
    for (const p of ['//zly.sk/', 'https://zly.sk/detail/1/a/', '/detail/1/../admin/', '/detail/1/a/?x=1', null]) expect(isOfferPath(p)).toBe(false);
    expect(isOfferPhotoPath('/foto/properties/1/full/a%20b.jpg')).toBe(true);
    for (const p of ['/foto/properties/1/full/../../x.jpg', '/foto/properties/1/full/%2e%2e%2fx.jpg', '/foto/properties/1/full/x.php', '//zly.sk/x.jpg', '/foto/properties/1/full/a.jpg?x']) expect(isOfferPhotoPath(p)).toBe(false);
  });
});

describe('menu Inzeráty', () => {
  it('má ho maklér a admin, Financiám ostáva sivé', () => {
    for (const role of ['broker', 'admin'] as const) expect(navFor(role).some((i) => i.href === '/crm/inzeraty/')).toBe(true);
    expect(sidebarFor('finance').flatMap((g) => g.items).find((i) => i.label === 'Inzeráty')?.href).toBeUndefined();
  });
});
