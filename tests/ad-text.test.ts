import { describe, expect, it } from 'vitest';
import { adFactsList, adTextPrompt, sanitizeAdText, AD_TEXT_SYSTEM, type AdFacts } from '../lib/crm/ad-text';

const f: AdFacts = { title: '3-izbový byt Ružomberok', transaction: 'predaj', property_type: 'Byt', locality: 'Ružomberok', price: '149000', price_on_request: false,
  area_m2: '68', land_area_m2: '', rooms: '3', floor: '4', condition: 'Čiastočná rekonštrukcia', energy_class: 'B' };

describe('návrh popisu inzerátu', () => {
  it('do promptu idú len neprázdne údaje o nehnuteľnosti', () => {
    const l = adFactsList(f);
    expect(l).toContain('Cena: 149000 €');
    expect(l).toContain('Úžitková plocha: 68 m²');
    expect(l).not.toContain('Pozemok');
    expect(adFactsList({ ...f, price_on_request: true })).toContain('Cena: dohodou');
  });
  it('ošetrí znaky, ktoré by rozbili prompt', () => {
    expect(adFactsList({ ...f, title: 'A<script>\nB' })).not.toMatch(/[<>]/);
    expect(adTextPrompt(f)).toContain('Údaje o nehnuteľnosti');
  });
  it('systémový prompt zakazuje vymýšľanie a kontakty', () => {
    expect(AD_TEXT_SYSTEM).toMatch(/Nič si nevymýšľaj/);
    expect(AD_TEXT_SYSTEM).toMatch(/telefón, e-mail/);
  });
  it('odpoveď sa očistí od markdownu, kontaktov a čísel', () => {
    const t = sanitizeAdText('## Byt\n**Pekný** byt. Volajte +421 951 161 561 alebo pište a.b@firma.sk, RČ 850101/1234.\n\n\n\nKoniec');
    expect(t).not.toMatch(/[#*]/);
    expect(t).not.toMatch(/@|\+421/);
    expect(t).not.toContain('850101/1234');
    expect(t).not.toMatch(/\n{3}/);
  });
  it('dĺžka je obmedzená', () => {
    expect(sanitizeAdText('x'.repeat(9000)).length).toBe(4000);
    expect(sanitizeAdText(null)).toBe('');
  });
});
