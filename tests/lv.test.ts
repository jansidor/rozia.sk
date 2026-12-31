import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { lvNoFor, ownerShareForKind, sharesLabel, htmlToText, mandateDraftFromLv, mergeLv, parseLvText, scopeLv, suggestPropertyType, toStoredLv, toStoredOwners, ownerAddress } from '../lib/crm/lv';
import { parseStoredLv, parseStoredOwners } from '../lib/crm/lv-stored';

const fx = (n: string) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8');

describe('LV: byt s dvoma vlastníkmi a záložným právom (vzorový text, nie skutočný výpis)', () => {
  const lv = parseLvText(fx('lv-byt.txt'));
  it('hlavička', () => {
    expect(lv.lvNo).toBe('4512');
    expect(lv.district).toBe('Ružomberok');
    expect(lv.municipality).toBe('RUŽOMBEROK');
    expect(lv.cadastralArea).toBe('Ružomberok');
  });
  it('stavba a byt', () => {
    expect(lv.buildings).toEqual([{ supisne: '2000', parcel: '2000/25', description: 'Bytový dom Klačno' }]);
    expect(lv.units).toEqual([{ entrance: '25', floor: '3', number: '12', commonShare: '6812/385624' }]);
  });
  it('vlastníci s podielmi, bez rodných čísel', () => {
    expect(lv.owners.map((o) => [o.name, o.share, o.birthDate])).toEqual([
      ['Novák Ján', '1/2', '01.01.1970'],
      ['Nováková Mária', '1/2', '15.02.1975'],
    ]);
    expect(JSON.stringify(lv)).not.toMatch(/700101|755215/);
  });
  it('ťarcha a upozornenia', () => {
    expect(lv.encumbrances).toHaveLength(1);
    expect(lv.encumbrances[0]).toMatch(/^Záložné právo v prospech Slovenská sporiteľňa.*V 456\/2015/);
    expect(lv.hasPlomba).toBe(false);
    expect(lv.warnings.join(' ')).toMatch(/ťarchy/);
    expect(lv.warnings.join(' ')).toMatch(/Vlastníkov je 2/);
  });
  it('návrh náboru', () => {
    const d = mandateDraftFromLv(lv, 'byty');
    expect(d).toMatchObject({ lvNo: '4512', parcelNo: '2000/25', areaM2: '', address: 'Ružomberok, súp. č. 2000, byt č. 12' });
    expect(d.note).toMatch(/Vlastníci: Novák Ján \(1\/2\); Nováková Mária \(1\/2\)/);
  });
});

describe('LV: pozemky C aj E, plomba', () => {
  const lv = parseLvText(fx('lv-pozemok.txt'));
  it('parcely s registrom a výmerou', () => {
    expect(lv.parcels).toEqual([
      { register: 'C', number: '512/7', areaM2: 612, kind: 'Trvalý trávny porast' },
      { register: 'C', number: '512/8', areaM2: 200, kind: 'Záhrada' },
      { register: 'E', number: '1044', areaM2: 1312, kind: 'Orná pôda' },
    ]);
    expect(lv.owners).toHaveLength(1);
    expect(lv.encumbrances).toEqual([]);
    expect(lv.hasPlomba).toBe(true);
  });
  it('pri pozemku navrhne súčet výmer', () => {
    expect(mandateDraftFromLv(lv, 'pozemky').areaM2).toBe('2124');
    expect(mandateDraftFromLv(lv, 'byty').areaM2).toBe('');
    expect(mandateDraftFromLv(lv, 'pozemky').address).toBe('Liptovský Trnovec');
  });
});

describe('LV: iné vstupy', () => {
  it('HTML výpis prejde cez htmlToText', () => {
    const html = `<html><body><p>Okres: Ružomberok</p><p>Obec: LIKAVKA</p><p>Katastrálne&nbsp;územie: Likavka</p><h2>LIST VLASTNÍCTVA č. 77</h2>
      <h3>ČASŤ A: MAJETKOVÁ PODSTATA</h3><p>PARCELY registra "C" evidované na katastrálnej mape</p>
      <table><tr><td>301/2</td><td>540</td><td>Zastavaná plocha a nádvorie</td><td>15</td></tr></table>
      <h3>ČASŤ B: VLASTNÍCI A INÉ OPRÁVNENÉ OSOBY</h3><table><tr><td>1</td><td>Malý Juraj, Likavka 12, SR</td><td>1 / 1</td></tr></table>
      <h3>ČASŤ C: ŤARCHY</h3><p>Bez zápisu.</p></body></html>`;
    const lv = parseLvText(htmlToText(html));
    expect(lv.lvNo).toBe('77');
    expect(lv.cadastralArea).toBe('Likavka');
    expect(lv.parcels[0]).toMatchObject({ number: '301/2', areaM2: 540 });
    expect(lv.owners[0]).toMatchObject({ name: 'Malý Juraj', share: '1/1' });
  });
  it('sken bez textu vráti len upozornenie', () => {
    const lv = parseLvText('   \n  ');
    expect(lv.owners).toEqual([]);
    expect(lv.warnings[0]).toMatch(/sken/);
  });
  it('iný dokument nevymyslí údaje', () => {
    const lv = parseLvText('Faktúra č. 2026001\n'.repeat(20));
    expect(lv.lvNo).toBeNull();
    expect(lv.owners).toEqual([]);
    expect(lv.warnings.join(' ')).toMatch(/časti A a B/);
  });
});

import { itemsToLines } from '../lib/crm/pdf-text';
describe('PDF: skladanie riadkov', () => {
  it('zoradí podľa výšky a stĺpce oddelí medzerami', () => {
    const it = (str: string, x: number, y: number, width = str.length * 5) => ({ str, transform: [1, 0, 0, 1, x, y], width });
    const text = itemsToLines([it('612', 100, 700), it('512/7', 20, 700), it('Okres:', 20, 760), it(' Ružomberok', 50, 760)]);
    expect(text).toBe('Okres: Ružomberok\n512/7   612');
  });
});

describe('LV: hlavička bez širokých medzier (text z PDF)', () => {
  it('okres sa neprilepí k dátumu vyhotovenia', () => {
    const lv = parseLvText(`${fx('lv-byt.txt').replace(/ {2,}/g, ' ')}`);
    expect(lv.district).toBe('Ružomberok');
    expect(lv.municipality).toBe('RUŽOMBEROK');
    expect(lv.owners).toHaveLength(2);
  });
});

describe('LV: nový výpis ESKN (2026)', () => {
  const lv = parseLvText(fx('lv-eskn-2026.txt'));
  it('číslo LV, okres, obec a k. ú. bez kódov a dátumu platnosti', () => {
    expect(lv.lvNo).toBe('218');
    expect(lv.district).toBe('Ružomberok');
    expect(lv.municipality).toBe('Lisková');
    expect(lv.cadastralArea).toBe('Lisková');
  });
  it('parcely s druhom zalomeným na ďalší riadok, stavba, vlastníci', () => {
    expect(lv.parcels).toEqual([
      { register: 'C', number: '1226/12', areaM2: 406, kind: 'Zastavaná plocha a nádvorie' },
      { register: 'C', number: '1226/122', areaM2: 494, kind: 'Záhrada' },
    ]);
    expect(lv.buildings).toEqual([{ supisne: '99', parcel: '1226/12', description: 'rodinný dom' }]);
    expect(lv.owners.map((o) => o.share)).toEqual(['3/4', '1/4']);
    expect(lv.owners[0]!.birthDate).toBe('01.01.1950');
  });
  it('„Bez tiarch.“ a pätička strany nie sú ťarchy', () => {
    expect(lv.encumbrances).toEqual([]);
    expect(lv.warnings.join(' ')).not.toMatch(/ťarchy/);
  });
  it('LV rozdelený na dva súbory (A a B zvlášť) sa zlúči na rovnaký výsledok', () => {
    const t = fx('lv-eskn-2026.txt');
    const cut = t.indexOf('ČASŤ B');
    const head = t.slice(0, t.indexOf('ČASŤ A'));
    const m = mergeLv([parseLvText(t.slice(0, cut)), parseLvText(`${head}${t.slice(cut)}`)], ['a.pdf', 'b.pdf']);
    expect(m.lvNo).toBe('218');
    expect(m.parcels).toHaveLength(2);
    expect(m.owners).toHaveLength(2);
    expect(m.warnings.join(' ')).not.toMatch(/Nenašli sme vlastníkov|Nenašli sme parcely/);
  });
});

describe('LV: dom bez pozemku a vlastník zapísaný dvakrát', () => {
  const lv = parseLvText(fx('lv-eskn-dom-bez-pozemku.txt'));
  it('načíta LV, stavbu a parcelu pod ňou', () => {
    expect(lv.lvNo).toBe('14335');
    expect(lv.buildings).toEqual([{ supisne: '7202', parcel: '9133', description: 'Rodinný dom' }]);
    expect(lv.parcels).toEqual([]);
    expect(lv.encumbrances).toEqual([]);
  });
  it('rovnaký vlastník 1/2 + 1/2 sa spojí na 1/1', () => {
    expect(lv.owners).toHaveLength(1);
    expect(lv.owners[0]!.share).toBe('1/1');
    expect(lv.warnings.join(' ')).not.toMatch(/Vlastníkov je/);
  });
  it('upozorní, že pozemok pod stavbou nie je na LV', () => {
    expect(lv.warnings.join(' ')).toMatch(/Pozemok pod stavbou \(parc\. č\. 9133\) nie je na LV evidovaný/);
    expect(lv.warnings.join(' ')).not.toMatch(/Nenašli sme parcely/);
  });
});

describe('LV: výpis z cica.vugk.sk, vlastník bez rodného čísla, meno nad poradovým číslom', () => {
  const lv = parseLvText(fx('lv-cica-bez-rc.txt'));
  it('nájde vlastníka, podiel a dátum narodenia', () => {
    expect(lv.owners).toHaveLength(1);
    expect(lv.owners[0]!.name).toMatch(/^Vzorový Jozef/);
    expect(lv.owners[0]!.share).toBe('1/1');
    expect(lv.owners[0]!.birthDate).toBe('01.01.1970');
  });
  it('parcely a ťarchy', () => {
    expect(lv.parcels.map((p) => p.number)).toEqual(['6/5', '7/9']);
    expect(lv.encumbrances).toEqual([]);
  });
});

describe('LV: ťarchy v ESKN formáte časti C a v Poznámkach', () => {
  it('časť C bez poradového čísla („Vlastník poradové číslo 1 Záložné právo …“)', () => {
    const lv = parseLvText(fx('lv-eskn-tarcha-c.txt'));
    expect(lv.encumbrances).toHaveLength(1);
    expect(lv.encumbrances[0]).toMatch(/^Vlastník č\. 1: Záložné právo v prospech Vzorovej banky/);
    expect(lv.encumbrances[0]).toMatch(/V 1\/13/);
    expect(lv.warnings.join(' ')).toMatch(/ťarchy \(1\)/);
  });
  it('záložné právo len v Poznámkach (časť C „Bez tiarch.“) sa nezahodí', () => {
    const lv = parseLvText(fx('lv-eskn-tarcha-poznamky.txt'));
    expect(lv.encumbrances.length).toBeGreaterThan(0);
    expect(lv.encumbrances.join(' ')).toMatch(/Záložné právo/);
    expect(lv.warnings.join(' ')).toMatch(/Poznámkach/);
  });
  it('čistý LV zostáva bez ťarchy', () => {
    expect(parseLvText(fx('lv-eskn-2026.txt')).encumbrances).toEqual([]);
  });
  it('vecné bremeno v titule nadobudnutia je ťarcha', () => {
    const t = fx('lv-eskn-2026.txt').replace('ČASŤ C: ŤARCHY', 'Tituly nadobudnutia\nRozsudok Okresného súdu 1C/1/2020 o zriadení vecného bremena; Z 1/2021;\nČASŤ C: ŤARCHY');
    expect(parseLvText(t).encumbrances.join(' ')).toMatch(/vecného bremena/);
  });
});

describe('LV: nový výpis (ESKN) – byt v bytovom dome s ťarchami v tabuľke časti C (anonymizovaná vzorka skutočného výpisu)', () => {
  const lv = parseLvText(fx('lv-eskn-byt-tarchy.txt'));
  it('byt je v časti B („Počet bytov“) vrátane podielu na spoločných častiach', () => {
    expect(lv.units).toEqual([{ entrance: '1', floor: '1', number: '1', commonShare: '867/52034' }]);
    expect(lv.buildings[0]).toMatchObject({ supisne: '1500', parcel: '2000' });
  });
  it('ťarchy bez poradových čísel („Vlastník poradové číslo 17“, „Pre všetkých vlastníkov“)', () => {
    expect(lv.encumbrances).toHaveLength(6);
    expect(lv.encumbrances[0]).toMatch(/^Všetci vlastníci: Záložné právo k bytu/);
    expect(lv.encumbrances[1]).toMatch(/^Vlastník č\. 17: Záložné právo v prospech Banka/);
    expect(lv.encumbrances.at(-1)).toMatch(/Exekučný príkaz/);
    expect(lv.warnings.join(' ')).toMatch(/ťarchy \(6\)/);
  });
  it('vlastník a chýbajúci pozemok', () => {
    expect(lv.lvNo).toBe('9999');
    expect(lv.owners).toHaveLength(1);
    expect(lv.owners[0]).toMatchObject({ share: '1/1', birthDate: '01.01.1970' });
    expect(lv.warnings.join(' ')).toMatch(/Pozemok pod stavbou/);
  });
});

describe('LV: nový výpis (ESKN) – pozemok, dvaja vlastníci po 1/2 s titulom, bez ťarchy (anonymizovaná vzorka)', () => {
  const lv = parseLvText(fx('lv-eskn-pozemok-2-vlastnici.txt'));
  it('parcela, vlastníci a bez ťarchy', () => {
    expect(lv.parcels).toEqual([{ register: 'C', number: '2000/3', areaM2: 365, kind: 'Zastavaná plocha a nádvorie' }]);
    expect(lv.owners.map((o) => [o.share, o.birthDate])).toEqual([['1/2', '01.01.1970'], ['1/2', '02.02.1980']]);
    expect(lv.encumbrances).toEqual([]);
  });
});

describe('LV: nový výpis (ESKN) – celý bytový dom s viac bytmi, BSM a s.r.o. (syntetická vzorka podľa skutočného výpisu)', () => {
  const lv = parseLvText(fx('lv-eskn-bytovy-dom-viac-bytov.txt'));
  it('všetky byty s podielmi (blok pre každý byt, medzi nimi vlastníci)', () => {
    expect(lv.units).toEqual([
      { entrance: '1500', floor: '1', number: '1', commonShare: '497/24959' },
      { entrance: '1500', floor: '1', number: '2', commonShare: '367/24959' },
      { entrance: '1500', floor: '2', number: '3', commonShare: '412/24959' },
    ]);
    expect(lv.warnings.join(' ')).toMatch(/LV obsahuje 3 bytov/);
  });
  it('dátum narodenia zalomený na ďalší riadok, BSM, právnická osoba bez dátumu', () => {
    expect(lv.owners.map((o) => [o.share, o.birthDate])).toEqual([['1/1', '01.01.1970'], ['1/1', '02.02.1960'], ['1/1', null]]);
    expect(lv.owners[0]!.detail).not.toMatch(/narodenia/i);
    expect(lv.owners[2]!.name).toBe('Vzorový Obchod, s.r.o.');
  });
  it('ťarchy: číslo „1“ v „Vlastník poradové číslo“ ani riadok s číslami nerozbijú zápisy', () => {
    expect(lv.encumbrances).toHaveLength(2);
  });
});

describe('LV: rodinný dom, pozemok pod stavbou je na inom LV (anonymizovaná vzorka)', () => {
  const lv = parseLvText(fx('lv-eskn-dom-pozemok-na-inom-lv.txt'));
  it('upozorní na LV pozemku; vlastník v BSM', () => {
    expect(lv.buildings).toEqual([{ supisne: '40', parcel: '2001', description: 'Rodinný dom' }]);
    expect(lv.warnings.join(' ')).toMatch(/parc\. č\. 2001\) je na LV č\. 9996/);
    expect(lv.owners.map((o) => [o.share, o.birthDate])).toEqual([['1/2', '01.01.1945'], ['1/2', '01.01.1945']]);
    // Vecné bremeno je zapísané len v „Iných údajoch“ vlastníkov (časť C: „Bez tiarch.“), preto sa musí zachytiť.
    expect(lv.encumbrances).toHaveLength(1);
    expect(lv.encumbrances[0]).toMatch(/vecné bremeno/);
    expect(lv.warnings.join(' ')).toMatch(/Poznámkach alebo v tituloch/);
  });
});

describe('LV: predvolený typ nehnuteľnosti', () => {
  it('byt v bytovom dome → byty, dom → domy, pozemok → pozemky', () => {
    expect(suggestPropertyType(parseLvText(fx('lv-eskn-byt-tarchy.txt')))).toBe('byty');
    expect(suggestPropertyType(parseLvText(fx('lv-eskn-2026.txt')))).toBe('domy');
    expect(suggestPropertyType(parseLvText(fx('lv-pozemok.txt')))).toBe('pozemky');
    expect(suggestPropertyType({ units: [], parcels: [], buildings: [{ supisne: '1', parcel: '1', description: 'Bytový dom' }] })).toBe('byty');
  });
});

describe('LV: vlastníci na uloženie k náboru', () => {
  it('adresa bez titulov, štátu a zvyškov hlavičky; rodné číslo nikdy', () => {
    expect(ownerAddress('Mgr., Ulica 1/1, Mesto, PSČ 000 00, SR , Dátum')).toBe('Ulica 1/1, 000 00 Mesto');
    expect(ownerAddress('Hlavná 5, Ružomberok, PSČ 034 01, SR, rodné číslo: 700101/1234')).toBe('Hlavná 5, 034 01 Ružomberok');
    expect(ownerAddress('SR')).toBeNull();
  });
  it('z reálneho tvaru výpisu: meno, adresa, ISO dátum narodenia, podiel, klient', () => {
    const lv = parseLvText(fx('lv-cica-bez-rc.txt'));
    const o = toStoredOwners(lv, 0);
    expect(o).toEqual([{ name: expect.stringMatching(/^Vzorový Jozef/), address: 'Ulica 1/1, 000 00 Mesto', birthDate: '1970-01-01', share: '1/1', isClient: true }]);
    expect(JSON.stringify(o)).not.toMatch(/\d{6}\s*\/\s*\d{3,4}/);
  });
  it('viac vlastníkov: iba jeden je klient', () => {
    const lv = parseLvText(fx('lv-eskn-dom-pozemok-na-inom-lv.txt'));
    const o = toStoredOwners(lv, 1);
    expect(o.length).toBeGreaterThan(1);
    expect(o.filter((x) => x.isClient)).toHaveLength(1);
    expect(o[1]!.isClient).toBe(true);
  });
  it('parseStoredOwners odmietne rodné číslo, cudzie pole a dvoch klientov', () => {
    const ok = [{ name: 'Vzorová Eva', address: 'Hlavná 1', birthDate: '1970-01-01', share: '1/2', isClient: true }];
    expect(parseStoredOwners(JSON.stringify(ok))).toEqual(ok);
    expect(parseStoredOwners([{ ...ok[0], name: 'Vzorová Eva 700101/1234' }])).toBeNull();
    expect(parseStoredOwners([{ ...ok[0], address: 'Hlavná 1, 7001011234' }])).toBeNull();
    expect(parseStoredOwners([{ ...ok[0], rodneCislo: '7001011234' }])).toBeNull();
    expect(parseStoredOwners([ok[0], { ...ok[0], name: 'B' }])).toBeNull();
    expect(parseStoredOwners('{zlý json')).toBeNull();
    expect(parseStoredOwners([])).toBeNull();
  });
});

describe('LV celého bytového domu: zúženie na byt vybraného klienta', () => {
  const lv = parseLvText(fx('lv-eskn-bytovy-dom-viac-bytov.txt'));
  it('vlastník patrí k bytu, v ktorého bloku je zapísaný', () => {
    expect(lv.owners.map((o) => o.unit)).toEqual(['1500|1', '1500|2', '1500|3']);
    expect(lv.warnings.join(' ')).toMatch(/LV obsahuje 3 bytov. Zmluva sa vyplní pre byt vybraného klienta/);
    expect(lv.warnings.join(' ')).not.toMatch(/Vlastníkov je/);
  });
  it('uložený LV a vlastníci sú len z bytu klienta, ťarchy len jeho a spoločné', () => {
    const stored = toStoredLv(lv, 1);
    expect(stored.units).toEqual([{ entrance: '1500', floor: '1', number: '2', commonShare: '367/24959' }]);
    expect(stored.ownerCount).toBe(1);
    expect(toStoredOwners(lv, 1).map((o) => [o.isClient, o.share])).toEqual([[true, '1/1']]);
    const { lv: s, ownerIndex } = scopeLv(lv, 2);
    expect(ownerIndex).toBe(0);
    expect(s.units.map((u) => u.number)).toEqual(['3']);
    expect(s.encumbrances).toEqual([]);
    expect(scopeLv(lv, 1).lv.encumbrances).toHaveLength(1);
    expect(scopeLv(lv, 0).lv.encumbrances.join(' ')).toMatch(/Vlastník č\. 1:/);
  });
  it('adresa v návrhu náboru je podľa bytu klienta, nie prvého bytu', () => {
    expect(mandateDraftFromLv(lv, 'byty', 2).address).toMatch(/byt č\. 3/);
    expect(mandateDraftFromLv(lv, 'byty', 0).address).toMatch(/byt č\. 1/);
  });
  it('ten istý vlastník v dvoch bytoch sa nezlúči', () => {
    const t = fx('lv-eskn-bytovy-dom-viac-bytov.txt').replace('3 Vzorový Obchod, s.r.o., Hlavná 1500/3, Ružomberok, PSČ 034 01, SR, IČO: 00000003   1/1', '3 Vzorový Jozef r. Vzorový, Hlavná 1500/1, Ružomberok, PSČ 034 01, SR, Dátum narodenia:   1/1\n01.01.1970');
    const two = parseLvText(t);
    expect(two.owners.map((o) => [o.name.slice(0, 13), o.unit])).toEqual([['Vzorový Jozef', '1500|1'], ['Vzorový Peter', '1500|2'], ['Vzorový Jozef', '1500|3']]);
  });
  it('LV jedného bytu zostane bezo zmeny', () => {
    const one = parseLvText(fx('lv-byt.txt'));
    expect(scopeLv(one, 1).lv).toBe(one);
    expect(one.owners.every((o) => !o.unit)).toBe(true);
  });
});

describe('LV z cica.vugk.sk: hlavička s kódmi', () => {
  it('okres, obec a k. ú. bez číselných kódov (kód a názov oddelené viacerými medzerami)', () => {
    const lv = parseLvText(fx('lv-cica-bez-rc.txt'));
    expect(lv.district).toBe('Ružomberok');
    expect(lv.municipality).toBe('KALAMENY');
    expect(lv.cadastralArea).toBe('Kalameny');
  });
});

describe('LV: PDF výpis ESKN, pozemky registra E (vymyslené údaje)', () => {
  it('„(dat. nar. …)“ v mene, správca a „por. č.“ v zápise o správe', () => {
    const lv = parseLvText(fx('lv-eskn-pdf-1.txt'));
    expect(lv.lvNo).toBe('1111');
    expect(lv.parcels).toEqual([{ register: 'E', number: '100/3', areaM2: 14, kind: 'Orná pôda' }]);
    expect(lv.owners.map((o) => [o.name, o.birthDate, o.share])).toEqual([
      ['Vzorová Anna', '01.01.1950', '1/3'],
      ['Vzorový Peter', null, '1/3'],
      ['Vzor Invest s.r.o.', null, '1/3'],
    ]);
    expect(lv.owners[1]!.detail).toBe('');
    expect(lv.owners[2]!.detail).toBe('Ulica 1, Bratislava, PSČ 811 01, SR, IČO: 12345678');
    expect(lv.encumbrances).toEqual([]);
    expect(lv.warnings.join(' ')).toMatch(/por\. č\. 1, 3 je pod por\. č\. 4 správa/);
  });
  it('adresa a dátum narodenia na riadku pod menom', () => {
    const lv = parseLvText(fx('lv-eskn-pdf-2.txt'));
    expect(lv.owners.map((o) => [o.name, o.birthDate, o.share])).toEqual([
      ['Ukážková Eva Mária r. Ukážková', '02.03.1990', '1/3'],
      ['VZOROVÝ Peter', null, '1/3'],
      ['Vzor Invest s.r.o.', null, '1/3'],
    ]);
    expect(toStoredOwners(lv, 0)[0]).toMatchObject({ address: 'Vzorová 5/3, 034 01 Ružomberok', birthDate: '1990-03-02', isClient: true });
  });
  it('zalomené „Dátum / narodenia:“ nezostane v adrese', () => {
    const lv = parseLvText(fx('lv-eskn-pdf-3.txt'));
    expect(lv.parcels).toEqual([{ register: 'E', number: '200', areaM2: 8227, kind: 'Trvalý trávny porast' }]);
    expect(lv.owners[0]).toMatchObject({ name: 'Vzorová Anna r. Ukážková', detail: 'Ukážková 7/2, Ružomberok, PSČ 034 01, SR', birthDate: '01.01.1950', share: '1/2' });
    expect(toStoredOwners(lv, 0)[0]!.address).toBe('Ukážková 7/2, 034 01 Ružomberok');
  });
});

describe('LV: nový výpis (ESKN) – byt v bytovom dome s ťarchami v tabuľke časti C (anonymizovaná vzorka skutočného výpisu)', () => {
  const lv = parseLvText(fx('lv-eskn-byt-tarchy.txt'));
  it('byt je v časti B („Počet bytov“) vrátane podielu na spoločných častiach', () => {
    expect(lv.units).toEqual([{ entrance: '1', floor: '1', number: '1', commonShare: '867/52034' }]);
    expect(lv.buildings[0]).toMatchObject({ supisne: '1500', parcel: '2000' });
  });
  it('ťarchy bez poradových čísel („Vlastník poradové číslo 17“, „Pre všetkých vlastníkov“)', () => {
    expect(lv.encumbrances).toHaveLength(6);
    expect(lv.encumbrances[0]).toMatch(/^Všetci vlastníci: Záložné právo k bytu/);
    expect(lv.encumbrances[1]).toMatch(/^Vlastník č\. 17: Záložné právo v prospech Banka/);
    expect(lv.encumbrances.at(-1)).toMatch(/Exekučný príkaz/);
    expect(lv.warnings.join(' ')).toMatch(/ťarchy \(6\)/);
  });
  it('vlastník a chýbajúci pozemok', () => {
    expect(lv.lvNo).toBe('9999');
    expect(lv.owners).toHaveLength(1);
    expect(lv.owners[0]).toMatchObject({ share: '1/1', birthDate: '01.01.1970' });
    expect(lv.warnings.join(' ')).toMatch(/Pozemok pod stavbou/);
  });
});

describe('LV: nový výpis (ESKN) – pozemok, dvaja vlastníci po 1/2 s titulom, bez ťarchy (anonymizovaná vzorka)', () => {
  const lv = parseLvText(fx('lv-eskn-pozemok-2-vlastnici.txt'));
  it('parcela, vlastníci a bez ťarchy', () => {
    expect(lv.parcels).toEqual([{ register: 'C', number: '2000/3', areaM2: 365, kind: 'Zastavaná plocha a nádvorie' }]);
    expect(lv.owners.map((o) => [o.share, o.birthDate])).toEqual([['1/2', '01.01.1970'], ['1/2', '02.02.1980']]);
    expect(lv.encumbrances).toEqual([]);
  });
});

describe('LV: výpis z cica.vugk.sk s hlavičkou a pätičkou na každej strane (vymyslené údaje)', () => {
  const text = [
    'LV 100 https://cica.vugk.sk/LV_ED.aspx',
    'Okres : 508 Ružomberok Dátum vyhotovenia : 16.03.2025',
    'Obec : 510530 TESTOVO Čas vyhotovenia : 18:04',
    'Katastrálne územie : 822981 Testovo Údaje platné k : 14.03.2025 18:00',
    'VÝPIS Z LISTU VLASTNÍCTVA č. 100',
    'ČASŤ A: MAJETKOVÁ PODSTATA',
    'PARCELY registra "C" evidované na katastrálnej mape',
    'Počet parciel: 1',
    '6/5 217 zastavaná plocha a nádvorie 15 1 1 0',
    'Iné údaje',
    'právny vzťah k stavbe súpisné číslo 66 na parcele 6/5 je evidovaný na LV 1532',
    'Legenda',
    'ČASŤ B: VLASTNÍCI A INÉ OPRÁVNENÉ OSOBY',
    'Počet vlastníkov: 1',
    'Por. číslo Spoluvlastnícky podiel',
    'Vzorový Jozef r. Vzorový, Mgr., Hlavná 1, Testovo, PSČ 000 00, SR , Dátum',
    '1 1/1',
    'narodenia:01.01.1960 ',
    'Tituly nadobudnutia',
    'Darovacia zmluva; V 1/2020; Vklad povolený 21. 07. 2020;',
    'Poznámky',
    '1 z 2 16. 3. 2025, 18:06',
    'LV 100 https://cica.vugk.sk/LV_ED.aspx',
    'Bez zápisu',
    'Správcovia',
    'Bez zápisu',
    'ČASŤ C: Ťarchy',
    'K pozemku,',
    'k stavbe, k   Znenie ťarchy',
    'vlastníkovi',
    'Bez zápisu',
    'VÝPIS JE NEPOUŽITEĽNÝ NA PRÁVNE ÚKONY',
    '2 z 2 16. 3. 2025, 18:06',
  ].join('\n');

  it('pätička s dátumom nie je ťarcha ani poznámka', () => {
    const lv = parseLvText(text);
    expect(lv.encumbrances).toEqual([]);
    expect(lv.warnings.join(' ')).not.toMatch(/ťarch|Poznámkach/);
    expect(lv.owners).toHaveLength(1);
    expect(lv.owners[0]!.share).toBe('1/1');
    expect(lv.owners[0]!.birthDate).toBe('01.01.1960');
    expect(lv.parcels).toHaveLength(1);
  });

  it('upozorní na stavbu zapísanú na inom LV', () => {
    expect(parseLvText(text).warnings.join(' ')).toContain('Stavba súp. č. 66 na parcele 6/5 je na LV č. 1532');
  });
});

describe('LV: súbory z dvoch LV (pozemok a dom), tá istá osoba (vymyslené údaje)', () => {
  const land = [
    'Okres : 1 Testov', 'Obec : 2 Testovo', 'Katastrálne územie : 3 Testovo',
    'VÝPIS Z LISTU VLASTNÍCTVA č. 29', 'ČASŤ A: MAJETKOVÁ PODSTATA',
    'PARCELY registra "C" evidované na katastrálnej mape', '685 1278 Zastavaná plocha a nádvorie 15 1 1', 'Legenda',
    'ČASŤ B: VLASTNÍCI', 'Počet vlastníkov: 2',
    '1 Vzorová Anna r. Vzorová, Hlavná 1, Testovo, PSČ 000 00, SR,   1/3', 'Dátum narodenia: 01.02.1980',
    '2 Vzorový Peter r. Vzorový, Hlavná 2, Testovo, PSČ 000 00, SR,   2/3', 'Dátum narodenia: 03.04.1975',
    'ČASŤ C: ŤARCHY', 'Bez tiarch.',
  ].join('\n');
  const house = [
    'Okres : 1 Testov', 'Obec : 2 Testovo', 'Katastrálne územie : 3 Testovo',
    'VÝPIS Z LISTU VLASTNÍCTVA č. 1855 ČIASTOČNÝ', 'ČASŤ A: MAJETKOVÁ PODSTATA',
    'Stavby Počet stavieb: 1', '52 685 10 rodinný dom 1', 'Legenda',
    'ČASŤ B: VLASTNÍCI', 'Počet vlastníkov: 1',
    '1 Vzorová Anna r. Vzorová, Hlavná 1, Testovo, PSČ 000 00, SR,   1/2', 'Dátum narodenia: 01.02.1980',
    'Ostatní vlastníci nevyžiadaní.',
    'ČASŤ C: ŤARCHY', 'Bez tiarch.',
  ].join('\n');
  const lv = mergeLv([parseLvText(land), parseLvText(house)], ['a', 'b']);

  it('osoba je v zozname raz s podielom na každom LV', () => {
    expect(lv.owners).toHaveLength(2);
    expect(lv.owners[0]!.shares).toEqual([{ lvNo: '29', share: '1/3' }, { lvNo: '1855', share: '1/2' }]);
    expect(lv.warnings.join(' ')).toContain('Vlastníkov je 2');
  });
  it('upozorní na čiastočný výpis', () => {
    expect(lv.warnings.join(' ')).toMatch(/Výpis je čiastočný \(LV č\. 1855\).*1\/2/);
  });
  it('dom berie podiel a číslo z LV so stavbou, pozemok z LV s parcelami', () => {
    expect(toStoredLv(lv, 0, 'domy').ownerShare).toBe('1/2');
    expect(toStoredLv(lv, 0, 'domy').lvNo).toBe('1855');
    expect(toStoredLv(lv, 0, 'pozemky').ownerShare).toBe('1/3');
    expect(toStoredOwners(lv, 0, 'domy')[0]!.share).toBe('1/2');
    expect(mandateDraftFromLv(lv, 'domy', 0).lvNo).toBe('1855 (stavba) a 29 (pozemok)');
    expect(mandateDraftFromLv(lv, 'domy', 0).note).toContain('pozemok 1/3 (LV 29), dom 1/2 (LV 1855)');
  });
});

describe('LV: dom na jednom LV a pozemok na druhom (vymyslené údaje)', () => {
  const land = ['Okres : 1 Testov', 'Obec : 2 Testovo', 'Katastrálne územie : 3 Testovo', 'VÝPIS Z LISTU VLASTNÍCTVA č. 29', 'ČASŤ A: MAJETKOVÁ PODSTATA',
    'PARCELY registra "C" evidované na katastrálnej mape', '685 1278 Zastavaná plocha a nádvorie 15 1 1', 'Legenda', 'ČASŤ B: VLASTNÍCI', 'Počet vlastníkov: 2',
    '1 Vzorová Anna r. Vzorová, Hlavná 1, Testovo, PSČ 000 00, SR,   5/27', 'Dátum narodenia: 01.02.1980',
    '2 Vzorový Peter r. Vzorový, Hlavná 2, Testovo, PSČ 000 00, SR,   22/27', 'Dátum narodenia: 03.04.1975', 'ČASŤ C: ŤARCHY', 'Bez tiarch.'].join('\n');
  const house = ['Okres : 1 Testov', 'Obec : 2 Testovo', 'Katastrálne územie : 3 Testovo', 'VÝPIS Z LISTU VLASTNÍCTVA č. 1855', 'ČASŤ A: MAJETKOVÁ PODSTATA',
    'Stavby Počet stavieb: 1', '52 685 10 rodinný dom 1', 'Legenda', 'ČASŤ B: VLASTNÍCI', 'Počet vlastníkov: 1',
    '1 Vzorová Anna r. Vzorová, Hlavná 1, Testovo, PSČ 000 00, SR,   1/3', 'Dátum narodenia: 01.02.1980', 'ČASŤ C: ŤARCHY', 'Bez tiarch.'].join('\n');
  const lv = mergeLv([parseLvText(land), parseLvText(house)], ['a', 'b']);

  it('uložený LV má číslo LV a podiel zvlášť pre pozemok a stavbu', () => {
    const s = toStoredLv(lv, 0, 'domy');
    expect(s).toMatchObject({ lvNo: '1855', ownerShare: '1/3', landLvNo: '29', buildingLvNo: '1855', landShare: '5/27', buildingShare: '1/3' });
    expect(parseStoredLv(JSON.stringify(s))).not.toBeNull();
    expect(lvNoFor(s, 'dom')).toBe('1855 (stavba) a č. 29 (pozemok)');
    expect(lvNoFor(s, 'pozemok')).toBe('29');
    expect(ownerShareForKind(s, 'dom')).toBe('1/3 k stavbe a 5/27 k pozemku');
    expect(ownerShareForKind(s, 'pozemok')).toBe('5/27');
  });
  it('jeden LV: bez rozdelenia', () => {
    const s = toStoredLv(parseLvText(land), 0, 'pozemky');
    expect(s.landLvNo).toBeUndefined();
    expect(lvNoFor(s, 'dom')).toBe('29');
  });
  it('karta náboru: obe čísla LV podľa typu', () => {
    expect(mandateDraftFromLv(lv, 'domy', 0).lvNo).toBe('1855 (stavba) a 29 (pozemok)');
    expect(mandateDraftFromLv(lv, 'pozemky', 0).lvNo).toBe('29');
  });
});

describe('stav údajov výpisu (Údaje platné k)', () => {
  const fx = (n: string) => readFileSync(`tests/fixtures/${n}.txt`, 'utf8');
  it('berie stav údajov, nie dátum vyhotovenia', () => {
    expect(parseLvText(fx('lv-eskn-pdf-3')).asOf).toBe('2025-12-30');
    expect(parseLvText(fx('lv-eskn-2026')).asOf).toBe('2026-10-02');
  });
  it('bez dátumu stavu je null (dátum vyhotovenia sa nepoužije)', () => {
    expect(parseLvText(fx('lv-byt')).asOf).toBeNull();
  });
  it('zlúčenie: najstarší dátum, pri viacerých LV zvlášť; chýbajúci dátum dá null', () => {
    const a = parseLvText(fx('lv-eskn-pdf-3')), b = parseLvText(fx('lv-eskn-2026'));
    const m = mergeLv([a, b]);
    expect(m.asOf).toBe('2025-12-30');
    expect(m.asOfByLv?.length).toBe(2);
    expect(mergeLv([a, { ...b, asOf: null }]).asOf).toBeNull();
    expect(toStoredLv(m).asOf).toBe('2025-12-30');
    expect(parseStoredLv(JSON.stringify(toStoredLv(m)))?.asOfByLv?.length).toBe(2);
  });
});

describe('LV: meno a adresa vlastníka pre zmluvy (vymyslené údaje)', () => {
  it('meno z LV sa obráti na „Meno Priezvisko“, firmy ostanú', async () => {
    const { givenNameFirst } = await import('../lib/crm/lv');
    expect(givenNameFirst('Novák Ján')).toBe('Ján Novák');
    expect(givenNameFirst('Vzorová Mária r. Nováková')).toBe('Mária Vzorová r. Nováková');
    expect(givenNameFirst('Kováč Ján Peter')).toBe('Kováč Ján Peter');
    expect(givenNameFirst('NajBývanie s.r.o.')).toBe('NajBývanie s.r.o.');
    expect(givenNameFirst('Správa bytov Ružomberok')).toBe('Správa bytov Ružomberok');
    expect(givenNameFirst('Ing. Novák')).toBe('Ing. Novák');
    expect(givenNameFirst('Vzorová s.r.o.')).toBe('Vzorová s.r.o.');
    expect(givenNameFirst('Slovenská republika')).toBe('Slovenská republika');
    expect(givenNameFirst('Mesto Ružomberok')).toBe('Mesto Ružomberok');
  });
  it('rodné priezvisko za menom nie je súčasť adresy a patrí k menu', () => {
    const lv = parseLvText(fx('lv-byt.txt'));
    const o = toStoredOwners(lv, 0, 'byty');
    expect(o[1]!.name).toBe('Nováková Mária r. Horváthová');
    expect(o[1]!.address).toBe('Klačno 2000/25, 034 01 Ružomberok');
  });
  it('PSČ zalomené pod podiel (PDF z ESKN) sa nestratí', () => {
    const lv = parseLvText(fx('lv-eskn-pozemok-2-vlastnici.txt'));
    expect(toStoredOwners(lv, 0)[1]!.address).toBe('Hlavná 10/3, 034 01 Ružomberok');
  });
});
