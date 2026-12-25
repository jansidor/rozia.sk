/**
 * Ďalšie dokumenty k predaju vyplnené z náboru a listu vlastníctva: plnomocenstvo na prehlásenie energií, plnomocenstvo na prevod,
 * záznam o obhliadke a žiadosť o územnoplánovaciu informáciu. Text je v kóde (ako pri kúpnej zmluve) a Word sa vyrába cez `purchaseDocx`.
 * Čo Rozia nepozná (splnomocnenec, záujemca, rodné čísla, doklady), ostáva bodkované. Rodné čísla sa nikdy nedopĺňajú.
 * Text je NÁVRH podľa šablón z knižnice, pred použitím ho má skontrolovať právnik.
 */

import { companyLine } from './party-company';
import { formatNumber, floorOf, roomsSk, type ContractBroker } from './contract';
import { describeProperty, facts, type Party, type PropertyKind } from './reservation';
import { locativeSk, signPlaceSk } from './sk-locative';
import type { Block, PurchaseResult } from './purchase';
import { lvNoFor, ownerShareForKind, type StoredLv } from './lv';

export const EXTRA_DOCS = {
  'plnomocenstvo-energie': 'Plnomocenstvo na prehlásenie energií a služieb',
  'plnomocenstvo-prevod': 'Plnomocenstvo na prevod nehnuteľnosti',
  obhliadka: 'Záznam o vykonanej obhliadke',
  upi: 'Žiadosť o územnoplánovaciu informáciu',
} as const;
export type ExtraDoc = keyof typeof EXTRA_DOCS;
export const isExtraDoc = (v: string | null): v is ExtraDoc => v != null && Object.prototype.hasOwnProperty.call(EXTRA_DOCS, v);
/** Kód pre audit (log_document_generated, migrácia 0044). */
export const extraDocCode = (d: ExtraDoc) => `dalsie-${d}`;

export interface ExtraData {
  doc: ExtraDoc;
  kind: PropertyKind | null;
  seller: Party;
  coSellers?: Party[];
  lv: StoredLv | null;
  mandate: { lvNo: string | null; parcelNo: string | null; areaM2: number | null };
  address: string | null;
  ws?: { street: string | null; number: string | null; rooms: string | null; floor: string | null; area?: number | null } | null;
  broker?: ContractBroker;
  brokerRep?: string | null;
  signPlace: string | null;
  signDate: string | null;
  /** Hodnoty z formulára (zdroj: LV / pracovný list / hlas / ručne); dátumy už ako „d. m. rrrr“. */
  fields?: Record<string, string>;
}

const DOTS = '......................................';
const SHORT = '..............';

export function extraBlocks(d: ExtraData): PurchaseResult {
  const filled: string[] = [];
  const manual: string[] = [];
  const v = (label: string, value: string | null | undefined, dots = DOTS): string => {
    const s = (value ?? '').trim();
    if (s) { if (!filled.includes(label)) filled.push(label); return s; }
    if (!manual.includes(label)) manual.push(label);
    return dots;
  };
  const F = (k: string) => (d.fields?.[k] ?? '').trim() || null;
  const f = facts(d.lv, d.mandate);
  const b: Block[] = [];
  const add = (t: Block['t'], text: string) => b.push({ t, text });
  const people = [d.seller, ...(d.coSellers ?? [])];
  const place = `okres ${v('okres', f.district, SHORT)}, obec ${v('obec', f.muni, SHORT)}, katastrálne územie ${v('katastrálne územie', f.ku, SHORT)}`;
  const office = v('okresný úrad', f.office, SHORT);
  const lvNo = v('číslo LV', lvNoFor(d.lv, d.kind) ?? f.lvNo, SHORT);
  const street = [d.ws?.street, d.ws?.number].filter(Boolean).join(' ') || d.address || null;
  const signLoc = signPlaceSk(d.signPlace, [f.muni, d.broker?.city]) ?? locativeSk(f.muni);
  const signLine = `V ${v('miesto podpisu', signLoc, SHORT)} dňa ${v('dátum podpisu', d.signDate, SHORT)}`;
  let rcMissing = false;
  const rcOf = (k: string): string => { const x = F(k); if (x) return x; rcMissing = true; return DOTS; };
  const party = (label: string, p: Party | null, pre: string, i = 0) => {
    const key = (n: string) => (pre === 'seller' ? `seller${i + 1}_${n}` : `${pre}_${n}`);
    const co = p ? companyLine(F, pre === 'seller' ? `seller${i + 1}` : pre, v) : null;
    if (co) return `${label}: ${co}`;
    const name = p ? v('meno', p.name) : v('splnomocnenec – meno', F('agent_name'));
    const birth = p ? v('dátum narodenia', p.birthDate, SHORT) : v('splnomocnenec – dátum narodenia', F('agent_birth'), SHORT);
    const addr = p ? v('adresa', p.address) : v('splnomocnenec – adresa', F('agent_address'));
    const cit = v(p ? 'štátna príslušnosť splnomocniteľa' : 'splnomocnenec – štátna príslušnosť', F(key('citizenship')), SHORT);
    const doc = p ? (F(key('doc')) ?? DOTS) : v('splnomocnenec – doklad totožnosti', F('agent_doc'));
    if (p && !F(key('doc'))) rcMissing = true;
    return `${label}: ${name}${p?.birthName ? `, rodený/á ${p.birthName}` : ''}, narodený/á: ${birth}, rodné číslo: ${rcOf(key('rc'))}, trvale bytom: ${addr}, štátna príslušnosť: ${cit}, druh a číslo dokladu totožnosti: ${doc}`;
  };

  // ───── Plnomocenstvá ─────
  if (d.doc === 'plnomocenstvo-energie' || d.doc === 'plnomocenstvo-prevod') {
    const energie = d.doc === 'plnomocenstvo-energie';
    add('title', energie ? 'PLNOMOCENSTVO' : 'GENERÁLNE PLNOMOCENSTVO');
    add('sub', energie
      ? '(udelené splnomocnencovi podľa § 31 a nasl. Občianskeho zákonníka, zákon č. 40/1964 Zb., v znení neskorších predpisov)'
      : '(§ 31 a nasl. Občianskeho zákonníka, zákon č. 40/1964 Zb., v znení neskorších predpisov)');
    people.forEach((p, i) => add('p', party(people.length > 1 ? `Splnomocniteľ ${i + 1}` : 'Splnomocniteľ', p, 'seller', i)));
    add('p', 'a');
    add('p', party('Splnomocnenec', null, 'agent'));
    if (rcMissing) manual.push('rodné čísla a doklady totožnosti (len do Wordu)');
    const pl = people.length > 1;
    const prop = describeProperty({ lv: d.lv, kind: d.kind, mandate: d.mandate, address: street }, true);
    const shareOf = d.lv ? ownerShareForKind(d.lv, d.kind) : f.share;
    const share = f.owners != null && f.owners > 1 && shareOf
      ? (pl ? (f.owners === people.length && shareOf === `1/${f.owners}` ? `, každý v podiele ${shareOf}` : ` (podiel splnomocniteľa 1: ${shareOf}; podiely ostatných splnomocniteľov: ...../.....)`) : ` v podiele ${shareOf}`)
      : '';
    if (energie) {
      const unit = f.unit;
      const fl = floorOf(unit?.floor ?? d.ws?.floor ?? null);
      add('p', `${pl ? 'Splnomocnitelia previedli' : 'Splnomocniteľ previedol'} zmluvou o prevode vlastníctva ${d.kind === 'byt' ? 'bytu' : 'nehnuteľnosti'} (kúpnou zmluvou) zo dňa ${v('dátum prevodu nehnuteľnosti', F('transfer_date'), SHORT)} na splnomocnenca vlastnícke právo k ${d.kind === 'byt' ? `bytu č. ${v('číslo bytu', unit?.number, SHORT)}${fl ? `, na ${fl} nadzemnom podlaží` : ''}${unit?.entrance ? `, číslo vchodu ${unit.entrance}` : ''}, bytového domu so súp. číslom ${v('súpisné číslo', f.bld?.supisne, SHORT)}${street ? ` na ${street}` : ''}${f.muni ? `, ${f.muni}` : ''} (vrátane spoluvlastníckeho podielu na spoločných častiach, zariadeniach a pozemku)` : `nehnuteľnosti: ${v('nehnuteľnosť', prop)}`}${share}, tak ako je zapísaný na LV č. ${lvNo}, vedený Okresným úradom ${office}, katastrálny odbor, ${place} (ďalej len „${d.kind === 'byt' ? 'byt' : 'nehnuteľnosť'}“).`);
      add('p', `${pl ? 'Splnomocnitelia týmto splnomocňujú' : 'Splnomocniteľ týmto splnomocňuje'} splnomocnenca, aby v ${pl ? 'ich' : 'jeho'} mene odhlásil služby súvisiace s užívaním vyššie uvedenej nehnuteľnosti a tieto následne prehlásil na svoju osobu.`);
      add('p', `Za týmto účelom je splnomocnenec oprávnený v mene ${pl ? 'splnomocniteľov' : 'splnomocniteľa'} konať, podpisovať, podávať návrhy, žiadosti (oznámenia, podania a pod.) alebo ich brať späť, podávať riadne a mimoriadne opravné prostriedky, najmä vo vzťahu k:`);
      if (d.kind === 'byt') add('li', `správcovi bytového domu – ${v('správca domu', F('manager_name'))},`);
      ([['dodávateľovi vody', 'supplier_water'], ['dodávateľovi elektrickej energie', 'supplier_electricity'], ['dodávateľovi plynu', 'supplier_gas'], ['osobe uskutočňujúcej odvoz a likvidáciu odpadu', 'supplier_waste'], ['poskytovateľovi káblového televízneho pripojenia', 'supplier_tv'], ['poskytovateľovi telefonického pripojenia (pevné telefónne alebo internetové pripojenie)', 'supplier_phone']] as const)
        .forEach(([x, k]) => add('li', `${x} – ${v(`dodávateľ: ${k.replace('supplier_', '')}`, F(k))},`));
      add('li', 'iným orgánom, spoločnostiam (inštitúciám), ktoré vykonávajú alebo majú vykonávať službu (služby), ktoré sa dotýkajú predmetnej nehnuteľnosti.');
      add('p', 'Splnomocnenec uvedené plnomocenstvo v plnom rozsahu prijíma a je povinný prihlásiť svoju osobu ako poberateľa, resp. prijímateľa/užívateľa služieb súvisiacich s užívaním nehnuteľnosti.');
    } else {
      add('p', `Ako ${pl ? 'splnomocnitelia a spoluvlastníci' : 'splnomocniteľ a vlastník'} nehnuteľnosti: ${v('nehnuteľnosť', prop)}${share}, tak ako je zapísaná na LV č. ${lvNo}, vedený Okresným úradom ${office}, katastrálny odbor, ${place} (ďalej len „nehnuteľnosť“) týmto ${pl ? 'splnomocňujeme' : 'splnomocňujem'} splnomocnenca, aby v ${pl ? 'našom' : 'mojom'} mene vykonal nasledovné právne úkony, ktoré súvisia s prevodom vlastníckeho práva k uvedenej nehnuteľnosti na tretiu osobu (kupujúceho):`);
      [
        'dohodol podmienky sprostredkovania prevodu vlastníckeho práva k nehnuteľnosti so sprostredkovateľmi (realitnými sprostredkovateľmi), uzatvoril s nimi sprostredkovateľské zmluvy, výhradné alebo exkluzívne sprostredkovateľské zmluvy, dohody o zložení peňažnej zálohy a pod.,',
        'zabezpečil všetky potrebné doklady nevyhnutné na prevod vlastníckeho práva k nehnuteľnosti,',
        'dohodol podmienky prevodu, vrátane výšky kúpnej ceny a uzatvoril (podpísal) budúcu kúpnu zmluvu na nehnuteľnosť, vrátane dodatkov k tejto zmluve,',
        'dohodol podmienky a uzatvoril (podpísal) kúpnu zmluvu na nehnuteľnosť, vrátane dodatkov k tejto zmluve,',
        'prevzal v mene splnomocniteľa od tretej osoby (kupujúceho alebo hypotekárnej banky) kúpnu cenu, resp. jej časť za prevod vlastníckeho práva k nehnuteľnosti,',
        'podpísal a podal v mene splnomocniteľa návrh na vklad vlastníckeho práva do katastra nehnuteľností na základe uzavretej záložnej zmluvy a kúpnej zmluvy, doplnil alebo opravil toto podanie, vzal návrh späť, podával opravné prostriedky proti rozhodnutiam príslušného okresného úradu, resp. vykonával iné súvisiace procesné úkony,',
        'preberal doručované písomnosti súvisiace s prevodom nehnuteľnosti,',
        'protokolárne odovzdal nehnuteľnosť kupujúcemu,',
        'konal a rokoval pred príslušnými orgánmi a osobami, uskutočňoval všetky právne úkony potrebné a spojené s prevodom nehnuteľnosti na tretiu osobu.',
      ].forEach((x) => add('li', pl ? x.replace('v mene splnomocniteľa', 'v mene splnomocniteľov') : x));
      add('p', `${pl ? 'Splnomocnitelia udeľujú' : 'Splnomocniteľ udeľuje'} splnomocnencovi túto plnú moc najneskôr do ${v('platnosť plnomocenstva', F('validity_date'), SHORT)}.`);
      add('p', 'Splnomocnenec svojím podpisom potvrdzuje, že toto plnomocenstvo v plnom rozsahu prijíma.');
    }
    add('p', signLine);
    add('sign', [...people.map((p, i) => `${people.length > 1 ? `Splnomocniteľ ${i + 1}` : 'Splnomocniteľ'}\n${p.name}\n(podpis úradne overený)`), 'Splnomocnenec\n(podpis úradne overený)'].join('\n\n'));
  }

  // ───── Záznam o obhliadke ─────
  if (d.doc === 'obhliadka') {
    const br = d.broker;
    add('title', 'ZÁZNAM O VYKONANEJ OBHLIADKE');
    add('p', 'Obhliadku vykonala a informácie o nehnuteľnosti záujemcovi poskytla realitná kancelária:');
    add('p', `Realitná kancelária: ${v('realitná kancelária', br ? (br.tradeName ?? br.name) : null)}`);
    add('p', `Sídlo: ${v('sídlo', br ? [br.street, [br.zip, br.city].filter(Boolean).join(' ')].filter(Boolean).join(', ') : null)}`);
    add('p', `IČO: ${v('IČO', br?.ico, SHORT)}, e-mail: ${v('e-mail kancelárie', br?.email, SHORT)}`);
    add('p', `v zastúpení makléra: ${v('maklér', d.brokerRep)}`);
    add('p', 'Obhliadka bola vykonaná so záujemcom:');
    add('p', `Meno a priezvisko: ${v('záujemca – meno', F('visitor_name'))}`);
    add('p', `Bydlisko: ${v('záujemca – bydlisko', F('visitor_address'))}`);
    add('p', `Tel. číslo: ${v('záujemca – telefón', F('visitor_phone'), SHORT)}, e-mail: ${v('záujemca – e-mail', F('visitor_email'))}`);
    const prop = describeProperty({ lv: d.lv, kind: d.kind, mandate: d.mandate, address: street });
    add('p', `Dňa ${v('dátum obhliadky', F('view_date') ?? d.signDate, SHORT)} o ${v('čas obhliadky', F('view_time'), SHORT)} hod. vykonali zástupca realitnej kancelárie (maklér) a záujemca obhliadku nasledovnej nehnuteľnosti:`);
    add('p', `Nehnuteľnosť: ${v('nehnuteľnosť', prop)}`);
    add('p', `Lokalita (ulica): ${v('ulica', street, DOTS)}${f.muni ? `, ${f.muni}` : ''}`);
    const areaTxt = d.mandate.areaM2 != null ? `výmera ${formatNumber(d.mandate.areaM2)} m²` : null;
    add('p', `Ďalšia charakteristika nehnuteľnosti: ${[areaTxt, d.ws?.rooms ? roomsSk(d.ws.rooms) : null].filter(Boolean).join(', ') || DOTS}`);
    add('p', `Dôvod obhliadky – záujem o:  ${F('interest') === 'kupa' ? '☒' : '☐'} kúpu    ${F('interest') === 'najom' ? '☒' : '☐'} nájom`);
    add('p', 'Záujemca potvrdzuje, že prijal informácie o nehnuteľnosti, ako aj o možnosti jej odkúpenia / nájmu.');
    add('p', 'Bol záujemca spokojný, ako mu maklér predstavil nehnuteľnosť?   ☐ Spokojný   ☐ Nespokojný   ☐ Neviem posúdiť');
    add('p', 'Máte záujem o kontaktovanie s ponukou iných nehnuteľností, ktoré má realitná kancelária v ponuke?   ☐ Áno a súhlasím so spracovaním svojich údajov na tento účel   ☐ Nie');
    add('p', `Ak áno – typ nehnuteľnosti: ${DOTS}, lokalita: ${DOTS}, stav a ďalšia charakteristika: ${DOTS}, cena: ${SHORT}`);
    add('p', signLine);
    add('sign', 'Záujemca\n\nMaklér');
    add('p', 'Poučenie o ochrane osobných údajov a informácie k súhlasu so spracovaním osobných údajov sú v plnom znení v šablóne „Záznam o vykonanej obhliadke“ v knižnici Šablóny. Pred podpisom ich odovzdajte záujemcovi (tento návrh obsahuje len vyplniteľnú časť).');
  }

  // ───── Žiadosť o ÚPI ─────
  if (d.doc === 'upi') {
    const muni = f.muni;
    const ba = muni != null && /^Bratislava/i.test(muni);
    const target = ba
      ? 'Magistrát hlavného mesta SR Bratislavy\noddelenie územného rozvoja mesta\nPrimaciálne nám. 1\nP. O. Box 192\n814 99 Bratislava 1'
      : `Mesto / obec ${v('úrad', muni, DOTS)}\noddelenie územného plánovania (stavebný úrad)\n${v('adresa úradu', F('office_address'))}`;
    add('p', `Žiadateľ: ${v('meno', d.seller.name)}, trvale bytom ${v('adresa', d.seller.address)}, tel. č.: ${v('telefón', d.seller.phone, SHORT)}`);
    add('p', target.replace(/\n/g, ' · '));
    add('p', `V ${v('miesto podpisu', signLoc, SHORT)} dňa ${v('dátum podpisu', d.signDate, SHORT)}`);
    add('p', 'Vec: Žiadosť o vydanie územnoplánovacej informácie');
    const list = f.parcels.length ? f.parcels : [];
    const cap = (x: string) => x.toLowerCase();
    // Byt: pozemok pod bytovým domom (parcela z LV); druh a výmeru LV neuvádza.
    const underOnly = !list.length ? (f.underNo ?? d.mandate.parcelNo) : null;
    const parcelTxt = list.length
      ? list.map((p) => `parcelné číslo ${p.number}${p.kind ? `, druh pozemku ${cap(p.kind)}` : ''}${p.areaM2 != null ? `, výmera ${formatNumber(p.areaM2)} m²` : ''}`).join('; ')
      : `parcelné číslo ${v('parcely', underOnly, SHORT)}, druh pozemku ${SHORT}, výmera ${SHORT} m²`;
    if (list.length) filled.push('parcely'); else if (!underOnly) manual.push('parcely'); else manual.push('druh a výmera pozemku');
    const many = list.length > 1;
    add('p', `Týmto si Vás dovoľujem požiadať o vydanie územnoplánovacej informácie na ${many ? 'pozemky' : 'pozemok'}: ${parcelTxt}, ${many ? 'ktoré sa nachádzajú' : 'ktorý sa nachádza'} v katastrálnom území ${v('katastrálne územie', f.ku, SHORT)}, obec ${v('obec', muni, SHORT)}, okres ${v('okres', f.district, SHORT)}. ${many ? 'Pozemky sú vedené' : 'Pozemok je vedený'} na LV č. ${lvNo} Okresným úradom ${office}, katastrálny odbor. Kópiu z katastrálnej mapy prikladám. Dôvodom podania tejto žiadosti je potreba získať aktuálne informácie o možnostiach využitia ${many ? 'uvedených pozemkov' : 'uvedeného pozemku'}.`);
    add('p', 'Ďakujem, s úctou');
    add('sign', `${d.seller.name}\nžiadateľ`);
    add('p', 'Príloha: Kópia z katastrálnej mapy');
  }

  return { blocks: b, filled, manual: [...new Set(manual.filter((m) => !filled.includes(m)))] };
}
