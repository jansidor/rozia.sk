/**
 * Nájomná zmluva (byt, dom/stavba) vyplnená z náboru a listu vlastníctva. Text je v kóde ako pri kúpnej zmluve (`purchase.ts`),
 * Word sa vyrába cez `purchaseDocx`. Nájomca, rodné čísla, IBAN a čo Rozia nepozná ostáva bodkované. Rodné čísla sa nikdy nedopĺňajú.
 * Text je NÁVRH, kým ho neschváli právnik. Funkcia je čistá (bez siete a databázy), aby sa dala testovať.
 */

import { companyLine } from './party-company';
import { formatNumber, type ContractBroker } from './contract';
import { describeProperty, eurWordsSk, facts, type Party, type PropertyKind } from './reservation';
import { locativeSk, signPlaceSk } from './sk-locative';
import { lvNoFor, nameOrderUnsure, ownerShareForKind, type StoredLv } from './lv';
import type { Block, PurchaseResult } from './purchase';

export const LEASE_CODE = /^najomna-zmluva-(byt|dom|stavba)$/;
export const LEASE_KINDS: readonly PropertyKind[] = ['byt', 'dom', 'stavba'];
export const isLeaseKind = (k: PropertyKind | null): k is 'byt' | 'dom' | 'stavba' => k != null && LEASE_KINDS.includes(k);
export const leaseTemplateCode = (kind: PropertyKind) => `najomna-zmluva-${kind}`;

export interface LeaseData {
  kind: 'byt' | 'dom' | 'stavba';
  broker?: ContractBroker;
  /** Prenajímatelia: prvý je klient náboru, ďalší sú spoluvlastníci z LV (mandate_owners). */
  landlords: Party[];
  lv: StoredLv | null;
  ws?: { street: string | null; number: string | null; rooms: string | null; floor: string | null; area?: number | null } | null;
  mandate: { lvNo: string | null; parcelNo: string | null; areaM2: number | null };
  /** Mesačné nájomné v EUR (bez služieb). */
  rent: number | null;
  /** Mesačná záloha na služby v EUR. */
  services: number | null;
  /** Zábezpeka (kaucia) v EUR. */
  deposit: number | null;
  /** Začiatok nájmu „d. m. rrrr“. */
  start: string | null;
  /** Koniec nájmu „d. m. rrrr“; prázdne = na neurčitý čas. */
  end: string | null;
  signPlace: string | null;
  signDate: string | null;
  /** Údaje z formulára (kľúče v doc-fields.ts), dátumy „d. m. rrrr“. Rodné čísla sa len vložia do Wordu, nikde sa neukladajú. */
  fields?: Record<string, string>;
}

const DOTS = '..........................';
const SHORT = '..............';

const eur = (n: number) => `${formatNumber(n)} EUR`;
const eurSlovom = (n: number | null): string | null => {
  if (n == null) return null;
  const w = Number.isInteger(n) ? eurWordsSk(n) : null;
  return `${eur(n)}${w ? ` (slovom: ${w} eur)` : ''}`;
};

export function leaseBlocks(d: LeaseData): PurchaseResult {
  const filled: string[] = [];
  const manual: string[] = [];
  const v = (label: string, value: string | null | undefined, dots = DOTS): string => {
    const s = (value ?? '').trim();
    if (s) { if (!filled.includes(label)) filled.push(label); return s; }
    if (!manual.includes(label)) manual.push(label);
    return dots;
  };
  const f = facts(d.lv, d.mandate);
  const b: Block[] = [];
  const add = (t: Block['t'], text: string) => b.push({ t, text });
  const ll = d.landlords;
  const F = (k: string): string | null => (d.fields?.[k] ?? '').trim() || null;
  const rcMissing = { v: false };
  const rcOf = (k: string): string => { const x = F(k); if (!x) rcMissing.v = true; return x ?? DOTS; };
  const pl = ll.length > 1;
  const sg = (one: string, many: string) => (pl ? many : one);
  const L = sg('Prenajímateľ', 'Prenajímatelia');

  add('title', 'NÁJOMNÁ ZMLUVA');
  add('sub', 'uzatvorená podľa § 663 a nasl. zákona č. 40/1964 Zb. Občiansky zákonník (ďalej len „zmluva“)');

  add('h', 'Článok I – Zmluvné strany');
  ll.forEach((s, i) => {
    const lco = companyLine(F, `seller${i + 1}`, v);
    if (lco) { add('p', `${pl ? `Prenajímateľ ${i + 1}` : 'Prenajímateľ'}: ${lco}${s.email ? `, e-mail: ${s.email}` : ''}${s.phone ? `, tel. č.: ${s.phone}` : ''}`); return; }
    add('p', `${pl ? `Prenajímateľ ${i + 1}` : 'Prenajímateľ'}: ${v('meno prenajímateľa', s.name)}${s.birthName ? `, rodený/á ${s.birthName}` : ''}, dátum narodenia: ${v('dátum narodenia prenajímateľa', s.birthDate, SHORT)}, rodné číslo: ${rcOf(`seller${i + 1}_rc`)}, trvalý pobyt: ${v('adresa prenajímateľa', s.address)}${s.email ? `, e-mail: ${s.email}` : ''}${s.phone ? `, tel. č.: ${s.phone}` : ''}`);
  });
  if (ll.slice(1).some((x) => nameOrderUnsure(x.name))) manual.push('poradie mena spoluvlastníka (viac než dve slová)');
  if (rcMissing.v) manual.push('rodné čísla');
  add('p', pl ? '(ďalej spoločne len „prenajímatelia“)' : '(ďalej len „prenajímateľ“)');
  const noTenant = !F('tenant_name') && !F('tenant_company');
  /** Dvaja nájomcovia (manželia, spolubývajúci): druhý má vlastné polia tenant2_*. */
  const tp = !!(F('tenant2_name') || F('tenant2_company'));
  const tenantLine = (k: string, head: string): string => {
    const co = companyLine(F, k, v);
    if (co) return `${head}: ${co}${F(`${k}_email`) ? `, e-mail: ${F(`${k}_email`)}` : ''}${F(`${k}_phone`) ? `, tel. č.: ${F(`${k}_phone`)}` : ''}`;
    return `${head}: meno a priezvisko: ${v('nájomca: meno', F(`${k}_name`))}, dátum narodenia: ${v('nájomca: dátum narodenia', F(`${k}_birth`), SHORT)}, rodné číslo: ${rcOf(`${k}_rc`)}, štátna príslušnosť: ${v('nájomca: štátna príslušnosť', F(`${k}_citizenship`), SHORT)}, druh a číslo dokladu totožnosti: ${v('nájomca: doklad totožnosti', F(`${k}_doc`))}, trvalý pobyt: ${v('nájomca: adresa', F(`${k}_address`))}, e-mail: ${v('nájomca: e-mail', F(`${k}_email`))}, tel. č.: ${v('nájomca: telefón', F(`${k}_phone`), SHORT)}`;
  };
  add('p', tenantLine('tenant', tp ? 'Nájomca 1' : 'Nájomca'));
  if (tp) add('p', tenantLine('tenant2', 'Nájomca 2'));
  if (noTenant) manual.push('nájomca (všetky údaje)');
  if (rcMissing.v && !manual.includes('rodné čísla')) manual.push('rodné čísla');
  add('p', tp ? '(ďalej spoločne len „nájomca“; prenajímateľ a nájomca ďalej spoločne aj ako „zmluvné strany“)' : '(ďalej len „nájomca“; prenajímateľ a nájomca ďalej spoločne aj ako „zmluvné strany“)');

  add('h', 'Článok II – Predmet nájmu');
  const lvNo = v('číslo LV', lvNoFor(d.lv, d.kind) ?? f.lvNo, SHORT);
  const place = `okres ${v('okres', f.district, SHORT)}, obec ${v('obec', f.muni, SHORT)}, katastrálne územie ${v('katastrálne územie', f.ku, SHORT)}`;
  const office = v('okresný úrad', f.office, SHORT);
  const street = [d.ws?.street, d.ws?.number].filter(Boolean).join(' ') || null;
  const shareTxt = d.lv ? ownerShareForKind(d.lv, d.kind) : f.share;
  const known = f.owners != null && f.owners > 1 && shareTxt;
  const allEqual = pl && known && f.owners === ll.length && shareTxt === `1/${f.owners}`;
  const own = allEqual
    ? `podielovými spoluvlastníkmi, každý v podiele ${shareTxt}`
    : pl ? (shareTxt ? `podielovými spoluvlastníkmi (podiel prenajímateľa 1: ${shareTxt}; podiely ostatných prenajímateľov: ...../.....)` : 'podielovými spoluvlastníkmi v podieloch ...../.....')
      : known ? `podielovým spoluvlastníkom v podiele ${shareTxt}` : 'výlučným vlastníkom';
  if (pl && !allEqual) manual.push('podiely spoluvlastníkov');
  const prop = describeProperty({ lv: d.lv, kind: d.kind, mandate: d.mandate, address: street }, true);
  add('p', `1. ${L} ${pl ? 'sú' : 'je'} ${own} nehnuteľnosti zapísanej v katastri nehnuteľností vedenom Okresným úradom ${office}, katastrálnym odborom, ${place}, na liste vlastníctva č. ${lvNo}, a to: ${v('nehnuteľnosť', prop)} (ďalej len „predmet nájmu“).`);
  const areaVal = d.mandate.areaM2 ?? d.ws?.area ?? null;
  add('p', `2. Podlahová plocha predmetu nájmu je ${v('výmera', areaVal != null ? `${formatNumber(areaVal)} m²` : null, SHORT)}${d.ws?.rooms ? `, počet izieb: ${d.ws.rooms}` : ''}. Súčasťou predmetu nájmu je vybavenie a príslušenstvo uvedené v odovzdávacom protokole, ktorý je prílohou zmluvy.`);
  if (!d.ws?.rooms) manual.push('počet izieb');
  const enc = F('encumbrances');
  const encNone = enc != null && /^(žiadne|ziadne|bez ťarcha?|bez tarch)/i.test(enc);
  const encClause = encNone ? '.' : enc ? `, s výnimkou: ${enc.replace(/[.\s]+$/, '')}.` : `, s výnimkou: ${DOTS}.`;
  if (enc) filled.push('ťarchy a práva tretích osôb'); else manual.push('ťarchy a práva tretích osôb');
  add('p', `3. ${L} ${sg('vyhlasuje', 'vyhlasujú')}, že ${sg('je oprávnený', 'sú oprávnení')} predmet nájmu prenechať do nájmu a že na predmete nájmu neviaznu práva tretích osôb, ktoré by nájomcu obmedzovali v jeho užívaní${encClause}`);

  add('h', 'Článok III – Účel a doba nájmu');
  add('p', `1. ${L} ${sg('prenecháva', 'prenechávajú')} nájomcovi predmet nájmu do užívania na účel bývania nájomcu a osôb žijúcich s ním v spoločnej domácnosti a nájomca sa zaväzuje platiť nájomné a úhrady za služby podľa článku IV.`);
  const start = v('začiatok nájmu', d.start, SHORT);
  const ymd = (x: string | null) => { const m = (x ?? '').match(/^(\d+)\. (\d+)\. (\d{4})$/); return m ? Number(m[3]) * 10000 + Number(m[2]) * 100 + Number(m[1]) : null; };
  const sY = ymd(d.start), eY = ymd(d.end);
  if (sY != null && eY != null && eY <= sY) manual.push('koniec nájmu je pred začiatkom nájmu (skontrolujte dátumy)');
  if (d.end) {
    add('p', `2. Nájom sa dojednáva na dobu určitú, od ${start} do ${d.end}. Ak nájomca po uplynutí dohodnutej doby užíva predmet nájmu ďalej a prenajímateľ ho v lehote jedného mesiaca nevyzve na vypratanie, nájom sa nepredlžuje a platí lehota podľa zákona.`);
    filled.push('koniec nájmu');
  } else {
    add('p', `2. Nájom sa dojednáva na dobu neurčitú, od ${start}. Nájom možno skončiť dohodou, výpoveďou alebo odstúpením od zmluvy podľa článku VII.`);
    filled.push('nájom na neurčitý čas');
  }

  add('h', 'Článok IV – Nájomné a úhrady za služby');
  add('p', `1. Mesačné nájomné je ${v('nájomné', eurSlovom(d.rent))}.`);
  add('p', `2. Okrem nájomného nájomca ${d.services != null ? `platí mesačné preddavky na úhradu za služby spojené s užívaním predmetu nájmu (energie, voda, odvoz odpadu, internet, televízia a pod.) vo výške ${eurSlovom(d.services)}, ktoré sa raz ročne vyúčtujú podľa skutočnej spotreby.` : `platí mesačné preddavky na úhradu za služby spojené s užívaním predmetu nájmu (energie, voda, odvoz odpadu, internet, televízia a pod.) vo výške ${DOTS} EUR, ktoré sa raz ročne vyúčtujú podľa skutočnej spotreby.`}`);
  if (d.services != null) filled.push('preddavky na služby'); else manual.push('preddavky na služby');
  add('p', `3. Nájomné a preddavky na služby je nájomca povinný platiť vopred, najneskôr do ${v('splatnosť nájomného (deň v mesiaci)', F('pay_day'), SHORT)}. dňa príslušného kalendárneho mesiaca, na účet ${sg('prenajímateľa', 'prenajímateľov')} IBAN ${v('IBAN prenajímateľa', F('lessor_iban'))}, variabilný symbol ${v('variabilný symbol', F('var_symbol'), SHORT)}.`);
  add('p', '4. Ak je nájomca v omeškaní s platením nájomného alebo úhrad za služby, je povinný zaplatiť úrok z omeškania v zákonnej výške.');

  add('h', 'Článok V – Zábezpeka');
  if (d.deposit != null && d.deposit > 0) {
    add('p', `1. Nájomca zloží prenajímateľovi pri podpise tejto zmluvy zábezpeku (kauciu) vo výške ${eurSlovom(d.deposit)}.`);
    filled.push('zábezpeka');
  } else {
    add('p', `1. Nájomca zloží prenajímateľovi pri podpise tejto zmluvy zábezpeku (kauciu) vo výške ${DOTS} EUR.`);
    manual.push('zábezpeka');
  }
  add('p', `2. ${L} ${sg('je oprávnený', 'sú oprávnení')} zábezpeku použiť na úhradu nedoplatkov na nájomnom, službách a na úhradu škody spôsobenej na predmete nájmu. Nepoužitú časť zábezpeky ${sg('vráti', 'vrátia')} nájomcovi do 30 dní po skončení nájmu a odovzdaní predmetu nájmu.`);

  add('h', 'Článok VI – Práva a povinnosti zmluvných strán');
  add('p', `1. ${L} ${sg('odovzdá', 'odovzdajú')} nájomcovi predmet nájmu v stave spôsobilom na dohodnuté užívanie a spíše sa nájomcom odovzdávací protokol so stavmi meračov a počtom kľúčov.`);
  add('p', '2. Nájomca je povinný užívať predmet nájmu riadne, chrániť ho pred poškodením a dodržiavať domový poriadok. Drobné opravy a bežnú údržbu spojenú s užívaním hradí nájomca, ostatné opravy a údržbu hradí prenajímateľ.');
  add('p', `3. Nájomca nesmie predmet nájmu ani jeho časť prenechať do podnájmu tretej osobe ani vykonávať stavebné úpravy bez predchádzajúceho písomného súhlasu ${sg('prenajímateľa', 'prenajímateľov')}.`);
  add('p', `4. Nájomca umožní ${sg('prenajímateľovi', 'prenajímateľom')} po predchádzajúcom oznámení vstup do predmetu nájmu na účely kontroly a nevyhnutných opráv.`);
  add('p', `5. Domácich zvierat môže nájomca chovať v predmete nájmu len s predchádzajúcim súhlasom ${sg('prenajímateľa', 'prenajímateľov')}. Fajčenie v predmete nájmu: ${F('smoking') === 'dovolene' ? 'dovolené' : F('smoking') === 'zakazane' ? 'zakázané' : `${DOTS} (dovolené / zakázané)`}.`);
  if (F('smoking') === 'dovolene' || F('smoking') === 'zakazane') filled.push('fajčenie'); else manual.push('fajčenie');

  add('h', 'Článok VII – Skončenie nájmu');
  add('p', '1. Nájom skončí uplynutím dohodnutej doby (ak je nájom dohodnutý na dobu určitú), dohodou zmluvných strán, výpoveďou alebo odstúpením od zmluvy.');
  const nm = F('notice_months');
  const nmN = nm && /^\d+$/.test(nm) ? Number(nm) : null;
  const noticeTxt = nmN != null ? `${nmN} ${nmN === 1 ? 'mesiac' : nmN >= 2 && nmN <= 4 ? 'mesiace' : 'mesiacov'}` : `${v('výpovedná doba (mesiace)', nm, SHORT)} mesiace`;
  if (nmN != null) filled.push('výpovedná doba (mesiace)');
  add('p', `2. Výpovedná doba je ${noticeTxt} a začína plynúť prvým dňom mesiaca nasledujúceho po doručení písomnej výpovede druhej zmluvnej strane. ${L} ${sg('môže', 'môžu')} nájom vypovedať len z dôvodov ustanovených zákonom.`);
  add('p', `3. Pri skončení nájmu nájomca vypratá predmet nájmu, odovzdá ho ${sg('prenajímateľovi', 'prenajímateľom')} v stave zodpovedajúcom bežnému opotrebeniu a spíše sa o tom odovzdávací protokol.`);

  add('h', 'Článok VIII – Záverečné ustanovenia');
  add('p', '1. Zmluva nadobúda platnosť dňom podpisu oboma zmluvnými stranami a účinnosť dňom začiatku nájmu.');
  add('p', '2. Zmluvu možno meniť len písomnými dodatkami podpísanými oboma zmluvnými stranami. Vzťahy touto zmluvou neupravené sa riadia Občianskym zákonníkom.');
  add('p', `3. Zmluva je vyhotovená v ${v('počet rovnopisov', F('copies'), pl ? String(ll.length + 1) : '2')} rovnopisoch, z ktorých každá zmluvná strana dostane jeden.`);
  add('p', '4. Zmluvné strany vyhlasujú, že zmluvu uzatvárajú slobodne, vážne, určito a zrozumiteľne, že si ju prečítali a na znak súhlasu ju podpisujú.');
  if (d.broker) add('p', `5. Zmluva bola sprostredkovaná realitnou kanceláriou ${v('sprostredkovateľ', d.broker.tradeName ?? d.broker.name)}.`);

  const loc = signPlaceSk(d.signPlace, [f.muni, d.broker?.city]) ?? locativeSk(f.muni);
  add('p', `V ${v('miesto podpisu', loc, SHORT)} dňa ${v('dátum podpisu', d.signDate, SHORT)}`);
  add('sign', [...ll.map((x, i) => `${pl ? `Prenajímateľ ${i + 1}` : 'Prenajímateľ'}\n${F(`seller${i + 1}_company`) ?? x.name}`), ...(tp ? ['Nájomca 1\n' + (F('tenant_company') ?? F('tenant_name') ?? ''), 'Nájomca 2\n' + (F('tenant2_company') ?? F('tenant2_name') ?? '')] : ['Nájomca'])].join('\n\n'));

  if (tp) for (const x of b) if (x.t !== 'sign' && !/^Nájomca [12]:/.test(x.text)) x.text = tenantsPlural(x.text);
  return { blocks: b, filled, manual: [...new Set(manual.filter((m) => !filled.includes(m)))] };
}

/** Text nájomnej zmluvy pre dvoch nájomcov: slovesá a pády v množnom čísle. */
export function tenantsPlural(t: string): string {
  return t
    .replace(/nájomcovi predmet nájmu do užívania na účel bývania nájomcu a osôb žijúcich s ním v spoločnej domácnosti a nájomca sa zaväzuje platiť/, 'nájomcom predmet nájmu do užívania na účel bývania nájomcov a osôb žijúcich s nimi v spoločnej domácnosti a nájomcovia sa zaväzujú platiť')
    .replace(/Ak nájomca po uplynutí dohodnutej doby užíva predmet nájmu/, 'Ak nájomcovia po uplynutí dohodnutej doby užívajú predmet nájmu')
    .replace(/Okrem nájomného nájomca platí/, 'Okrem nájomného nájomcovia platia')
    .replace(/je nájomca povinný platiť vopred/, 'sú nájomcovia povinní platiť vopred')
    .replace(/Ak je nájomca v omeškaní s platením nájomného alebo úhrad za služby, je povinný zaplatiť/, 'Ak sú nájomcovia v omeškaní s platením nájomného alebo úhrad za služby, sú povinní zaplatiť')
    .replace(/Nájomca zloží /, 'Nájomcovia zložia ')
    .replace(/odovzdá nájomcovi predmet nájmu/, 'odovzdá nájomcom predmet nájmu').replace(/odovzdajú nájomcovi predmet nájmu/, 'odovzdajú nájomcom predmet nájmu')
    .replace(/Nájomca je povinný užívať predmet nájmu riadne, chrániť ho pred poškodením a dodržiavať domový poriadok\. Drobné opravy a bežnú údržbu spojenú s užívaním hradí nájomca,/, 'Nájomcovia sú povinní užívať predmet nájmu riadne, chrániť ho pred poškodením a dodržiavať domový poriadok. Drobné opravy a bežnú údržbu spojenú s užívaním hradia nájomcovia,')
    .replace(/Nájomca nesmie predmet/, 'Nájomcovia nesmú predmet')
    .replace(/Nájomca umožní /, 'Nájomcovia umožnia ')
    .replace(/môže nájomca chovať/, 'môžu nájomcovia chovať')
    .replace(/nájomca vypratá predmet nájmu, odovzdá ho/, 'nájomcovia vypratajú predmet nájmu, odovzdajú ho')
    .replace(/nájomca vypratá predmet nájmu/, 'nájomcovia vypratajú predmet nájmu')
    .replace(/ktoré by nájomcu obmedzovali/, 'ktoré by nájomcov obmedzovali')
    .replace(/vrátia nájomcovi do 30 dní/, 'vrátia nájomcom do 30 dní');
}
