/**
 * Kúpna zmluva (byt, dom/stavba, pozemok) vyplnená z náboru a listu vlastníctva.
 *
 * Na rozdiel od zmlúv o sprostredkovaní a rezervácie nemáme Word šablónu v knižnici, preto je text zmluvy v kóde (`purchaseBlocks`)
 * a z toho istého zdroja sa vyrába Word (`purchaseDocx`) aj text na kontrolu právnikom (`purchaseMarkdown`).
 * Údaje, ktoré Rozia nepozná, ostávajú bodkované na ručné doplnenie; rodné čísla sa nikdy nedopĺňajú.
 * Text je NÁVRH na kontrolu právnikom, nie hotový právny dokument.
 *
 * Funkcie sú čisté (bez siete a databázy), aby sa dali testovať.
 */

import { strToU8, zipSync } from 'fflate';
import { DEFAULT_BROKER, encode, floorOf, formatNumber, type ContractBroker } from './contract';
import { companyLine } from './party-company';
import { eurWordsSk, facts, type Party, type PropertyKind } from './reservation';
import { locativeSk, signPlaceSk } from './sk-locative';
import { lvIsSplit, lvNoFor, nameOrderUnsure, ownerShareForKind, type StoredLv } from './lv';

export const PURCHASE_CODE = /^kupna-zmluva-(byt|dom|pozemok|stavba)$/;
export const purchaseTemplateCode = (kind: PropertyKind) => `kupna-zmluva-${kind}`;

/** Spôsob úhrady zvyšku kúpnej ceny. */
export type PaymentMode = 'ucet' | 'uschova' | 'uver';
/** Kto platí správny poplatok za návrh na vklad. */
export type FeePayer = 'kupujuci' | 'predavajuci' | 'polovica';

export interface PurchaseData {
  kind: PropertyKind;
  broker?: ContractBroker;
  /** Predávajúci: prvý je klient náboru, ďalší sú spoluvlastníci z LV (mandate_owners). */
  sellers: Party[];
  lv: StoredLv | null;
  ws?: { street: string | null; number: string | null; rooms: string | null; floor: string | null; area?: number | null } | null;
  mandate: { lvNo: string | null; parcelNo: string | null; areaM2: number | null };
  /** Kúpna cena v EUR (z formulára, inak z ceny náboru). */
  price: number | null;
  /** Záloha zaplatená podľa rezervačnej dohody v EUR. */
  deposit: number | null;
  payment: PaymentMode;
  /** Správny poplatok za vklad; predvolene kupujúci. */
  fee?: FeePayer;
  signPlace: string | null;
  signDate: string | null;
  /** Údaje doplnené maklérom, z LV, z hlasu alebo z formulára (kľúče v doc-fields.ts). Dátumy sú už „d. m. rrrr“. Rodné čísla sa len vložia do Wordu, nikde sa neukladajú. */
  fields?: Record<string, string>;
}

export type Block = { t: 'title' | 'sub' | 'h' | 'p' | 'li' | 'sign'; text: string };
export interface PurchaseResult { blocks: Block[]; filled: string[]; manual: string[] }

const DOTS = '..........................';
const SHORT = '..............';

export function purchaseBlocks(d: PurchaseData): PurchaseResult {
  const filled: string[] = [];
  const manual: string[] = [];
  /** Hodnota alebo bodky; eviduje, čo sa vyplnilo a čo ostalo ručne. */
  const v = (label: string, value: string | null | undefined, dots = DOTS): string => {
    const s = (value ?? '').trim();
    if (s) { if (!filled.includes(label)) filled.push(label); return s; }
    if (!manual.includes(label)) manual.push(label);
    return dots;
  };
  const f = facts(d.lv, d.mandate);
  const b: Block[] = [];
  const add = (t: Block['t'], text: string) => b.push({ t, text });
  const sellers = d.sellers;
  /** Hodnota z formulára (prázdna = nezadaná). */
  const F = (k: string): string | null => (d.fields?.[k] ?? '').trim() || null;
  const anyRc = { missing: false };
  const rcOf = (k: string): string => { const x = F(k); if (!x) anyRc.missing = true; return x ?? DOTS; };
  /** Viac predávajúcich: slovesá a zámená v množnom čísle („Predávajúci predávajú“, „na ich účet“). */
  const pl = sellers.length > 1;
  const sg = (one: string, many: string) => (pl ? many : one);

  add('title', 'KÚPNA ZMLUVA');
  add('sub', d.kind === 'byt'
    ? 'uzatvorená podľa § 588 a nasl. zákona č. 40/1964 Zb. Občiansky zákonník a podľa zákona č. 182/1993 Z. z. o vlastníctve bytov a nebytových priestorov (ďalej len „zmluva“)'
    : 'uzatvorená podľa § 588 a nasl. zákona č. 40/1964 Zb. Občiansky zákonník (ďalej len „zmluva“)');

  // ───── I. Zmluvné strany ─────
  add('h', 'Článok I – Zmluvné strany');
  sellers.forEach((s, i) => {
    const head = sellers.length > 1 ? `Predávajúci ${i + 1}` : 'Predávajúci';
    const co = companyLine(F, `seller${i + 1}`, v);
    if (co) { add('p', `${head}: ${co}${s.email ? `, e-mail: ${s.email}` : ''}${s.phone ? `, tel. č.: ${s.phone}` : ''}`); return; }
    add('p', `${head}: ${v('meno predávajúceho', s.name)}${s.birthName ? `, rodený/á ${s.birthName}` : ''}, dátum narodenia: ${v('dátum narodenia predávajúceho', s.birthDate, SHORT)}, rodné číslo: ${rcOf(`seller${i + 1}_rc`)}, štátna príslušnosť: ${v('štátna príslušnosť predávajúcich', F(`seller${i + 1}_citizenship`), SHORT)}, rodinný stav: ${v('rodinný stav predávajúcich', F(`seller${i + 1}_marital`), SHORT)}, trvalý pobyt: ${v('adresa predávajúceho', s.address)}${s.email ? `, e-mail: ${s.email}` : ''}${s.phone ? `, tel. č.: ${s.phone}` : ''}`);
  });
  if (sellers.slice(1).some((x) => nameOrderUnsure(x.name))) manual.push('poradie mena spoluvlastníka (viac než dve slová)');
  if (anyRc.missing) manual.push('rodné čísla');
  add('p', sellers.length > 1 ? '(ďalej spoločne len „predávajúci“)' : '(ďalej len „predávajúci“)');
  const noBuyer = !F('buyer_name') && !F('buyer_company');
  /** Dvaja kupujúci (manželia alebo spoluvlastníci): druhý má vlastné polia buyer2_*. */
  const bp = !!(F('buyer2_name') || F('buyer2_company'));
  const buyerLine = (k: string, head: string): string => companyLine(F, k, v) ? `${head}: ${companyLine(F, k, v)}${F(`${k}_email`) ? `, e-mail: ${F(`${k}_email`)}` : ''}${F(`${k}_phone`) ? `, tel. č.: ${F(`${k}_phone`)}` : ''}` : `${head}: meno a priezvisko: ${v('kupujúci: meno', F(`${k}_name`))}, dátum narodenia: ${v('kupujúci: dátum narodenia', F(`${k}_birth`), SHORT)}, rodné číslo: ${rcOf(`${k}_rc`)}, štátna príslušnosť: ${v('kupujúci: štátna príslušnosť', F(`${k}_citizenship`), SHORT)}, rodinný stav: ${v('kupujúci: rodinný stav', F(`${k}_marital`), SHORT)}, trvalý pobyt: ${v('kupujúci: adresa', F(`${k}_address`))}, e-mail: ${v('kupujúci: e-mail', F(`${k}_email`))}, tel. č.: ${v('kupujúci: telefón', F(`${k}_phone`), SHORT)}`;
  add('p', buyerLine('buyer', bp ? 'Kupujúci 1' : 'Kupujúci'));
  if (bp) add('p', buyerLine('buyer2', 'Kupujúci 2'));
  if (noBuyer) manual.push('kupujúci (všetky údaje)');
  add('p', bp ? '(ďalej spoločne len „kupujúci“)' : '(ďalej len „kupujúci“)');
  add('p', '(predávajúci a kupujúci ďalej spoločne aj ako „zmluvné strany“)');

  // ───── II. Predmet zmluvy ─────
  add('h', 'Článok II – Predmet zmluvy');
  const lvNo = v('číslo LV', lvNoFor(d.lv, d.kind) ?? f.lvNo, SHORT);
  const shareTxt = d.lv ? ownerShareForKind(d.lv, d.kind) : f.share;
  const place = `okres ${v('okres', f.district, SHORT)}, obec ${v('obec', f.muni, SHORT)}, katastrálne územie ${v('katastrálne územie', f.ku, SHORT)}`;
  const office = v('okresný úrad', f.office, SHORT);
  const owners = f.owners;
  // Dom a pozemok na dvoch LV: podiely sú rôzne (stavba / pozemok) a viac predávajúcich ich má každý iný, preto sa nevypisuje jeden podiel za všetkých.
  const split = lvIsSplit(d.lv) && sellers.length > 1;
  const known = owners != null && owners > 1 && shareTxt;
  // Všetci spoluvlastníci predávajú a majú rovnaký podiel (1/2 pri dvoch, 1/3 pri troch…): „každý v podiele 1/2“. Inak podiel klienta a ostatné na doplnenie.
  const allEqual = pl && !split && known && owners === sellers.length && shareTxt === `1/${owners}`;
  const own = split
    ? (shareTxt ? `podielovými spoluvlastníkmi (podiel predávajúceho 1: ${shareTxt}; podiely ostatných predávajúcich: ...../.....)` : 'podielovými spoluvlastníkmi v podieloch ...../.....')
    : allEqual
      ? `podielovými spoluvlastníkmi, každý v podiele ${shareTxt}`
      : pl
        ? (shareTxt ? `podielovými spoluvlastníkmi (podiel predávajúceho 1: ${shareTxt}; podiely ostatných predávajúcich: ...../.....)` : 'podielovými spoluvlastníkmi v podieloch ...../.....')
        : known
          ? `podielovým spoluvlastníkom v podiele ${shareTxt}`
          : 'výlučným vlastníkom';
  if (pl && !allEqual) manual.push('podiely spoluvlastníkov');
  add('p', `1. Predávajúci ${sellers.length > 1 ? 'sú' : 'je'} ${own} nehnuteľností zapísaných v katastri nehnuteľností vedenom Okresným úradom ${office}, katastrálnym odborom, ${place}, na liste vlastníctva č. ${lvNo}, a to:`);

  const parcelLine = (p: StoredLv['parcels'][number]) => `parcela č. ${p.number}${p.register === 'E' ? ' (register E)' : p.register === 'C' ? ' (register C)' : ''}, ${p.kind ? p.kind.toLowerCase() : 'druh pozemku ......'}${p.areaM2 != null ? `, o výmere ${formatNumber(p.areaM2)} m²` : ''}`;
  const addr = [d.ws?.street, d.ws?.number].filter(Boolean).join(' ');
  if (d.kind === 'byt') {
    const u = f.unit;
    const fl = floorOf(u?.floor ?? d.ws?.floor ?? null);
    const flText = fl ? (/^\d+\.$/.test(fl) ? `na ${fl} poschodí` : fl) : null;
    add('li', `a) byt č. ${v('číslo bytu', u?.number, SHORT)}${flText ? ` ${flText}` : ''}${u?.entrance ? `, vo vchode č. ${u.entrance}` : ''}, v bytovom dome so súpisným číslom ${v('súpisné číslo', f.bld?.supisne, SHORT)}${addr ? ` (${addr}${f.muni ? `, ${f.muni}` : ''})` : ''}, postavenom na pozemku parcela č. ${v('parcela pod domom', f.underNo, SHORT)}${f.under?.areaM2 != null ? ` o výmere ${formatNumber(f.under.areaM2)} m²` : ''}, o celkovej výmere bytu ${v('výmera bytu', (d.mandate.areaM2 ?? d.ws?.area) != null ? formatNumber((d.mandate.areaM2 ?? d.ws?.area)!) : null, DOTS)} m²${d.ws?.rooms && !F('flat_desc') ? `, počet izieb: ${d.ws.rooms}` : ''}${F('flat_desc') ? `, pozostávajúci z: ${F('flat_desc')}` : ''},`);
    if (!d.ws?.rooms && !F('flat_desc')) manual.push('počet izieb a opis bytu');
    add('li', `b) spoluvlastnícky podiel ${v('podiel na spoločných častiach', u?.commonShare, SHORT)} na spoločných častiach a spoločných zariadeniach domu a na pozemku, na ktorom je dom postavený,`);
    add('li', `(ďalej len „byt“; byt spolu s podielom podľa písm. b) ďalej len „predmet kúpy“).`);
  } else if (d.kind === 'dom' || d.kind === 'stavba') {
    const what = d.kind === 'dom' ? 'rodinný dom' : 'stavba';
    add('li', `a) ${what} so súpisným číslom ${v('súpisné číslo', f.bld?.supisne, SHORT)}${addr ? ` (${addr}${f.muni ? `, ${f.muni}` : ''})` : ''}, postavený na pozemku parcela č. ${v('parcela pod domom', f.underNo, SHORT)}${f.under?.areaM2 != null ? ` o výmere ${formatNumber(f.under.areaM2)} m²` : ''}${F('flat_desc') ? `, ktorého súčasťou a príslušenstvom je: ${F('flat_desc')}` : ''},`);
    f.others.forEach((p, i) => add('li', `${String.fromCharCode(98 + i)}) pozemok – ${parcelLine(p)},`));
    if (!f.others.length) add('li', `b) pozemky ${DOTS}`);
    add('li', '(ďalej spoločne len „predmet kúpy“).');
  } else {
    if (f.parcels.length) f.parcels.forEach((p, i) => add('li', `${String.fromCharCode(97 + i)}) pozemok – ${parcelLine(p)}${i === f.parcels.length - 1 ? ' (ďalej len „predmet kúpy“).' : ','}`));
    else { manual.push('parcely'); add('li', `a) pozemok – parcela č. ${SHORT}, ${DOTS} (ďalej len „predmet kúpy“).`); }
    v('parcely', f.parcels.length ? 'áno' : null);
  }
  add('p', `2. Predávajúci ${sg('predáva', 'predávajú')} predmet kúpy${pl ? ' v rozsahu ich spoluvlastníckych podielov' : known ? ` v rozsahu svojho spoluvlastníckeho podielu ${shareTxt}` : ''} kupujúcemu do výlučného vlastníctva a kupujúci predmet kúpy${pl || known ? ' v tomto rozsahu' : ''} od ${sg('predávajúceho', 'predávajúcich')} kupuje a zaväzuje sa zaplatiť kúpnu cenu podľa článku IV tejto zmluvy.`);

  // ───── III. Vyhlásenia ─────
  add('h', 'Článok III – Vyhlásenia zmluvných strán');
  add('p', sellers.length > 1
    ? `1. Predávajúci vyhlasujú, že sú ${own} predmetu kúpy v rozsahu podľa článku II, že sú oprávnení s ním nakladať a že im nie je známe nič, čo by prevodu bránilo.`
    : `1. Predávajúci vyhlasuje, že je ${own} predmetu kúpy v rozsahu podľa článku II, že je oprávnený s ním nakladať a že mu nie je známe nič, čo by prevodu bránilo.`);
  const enc = F('encumbrances');
  const none = enc != null && /^(žiadne|ziadne|bez ťarcha?|bez tarch)/i.test(enc);
  const base2 = `2. Predávajúci ${sg('vyhlasuje', 'vyhlasujú')}, že na predmete kúpy neviaznu záložné práva, vecné bremená, predkupné práva, nájomné práva ani iné ťarchy a obmedzenia, a že nie je vedené exekučné ani iné konanie, ktoré by mohlo mať vplyv na prevod`;
  if (enc && !none) { add('p', `${base2}, okrem týchto: ${enc.replace(/[.\s]+$/, '')}.`); filled.push('ťarchy z časti C LV'); }
  else if (none) { add('p', `${base2}.`); filled.push('ťarchy z časti C LV'); }
  else {
    add('p', `${base2}, okrem týchto: ${DOTS}. (Doplniť podľa časti C listu vlastníctva a skutočného stavu; ak žiadne nie sú, vety za slovom „okrem“ vyškrtnúť.)`);
    manual.push('ťarchy z časti C LV');
  }
  add('p', '3. Kupujúci vyhlasuje, že sa s predmetom kúpy oboznámil obhliadkou, pozná jeho stav a s ohľadom na stav a na kúpnu cenu ho kupuje tak, ako stojí a leží, a že voči jeho stavu nemá výhrady.');
  add('p', d.kind === 'byt'
    ? '4. Predávajúci ' + sg('vyhlasuje', 'vyhlasujú') + ', že ku dňu odovzdania ' + sg('nemá', 'nemajú') + ' voči správcovi ani spoločenstvu vlastníkov bytov nedoplatky na zálohách za plnenia spojené s užívaním bytu ani na príspevkoch do fondu prevádzky, údržby a opráv. Ak také nedoplatky ku dňu odovzdania existujú, ' + sg('uhradí', 'uhradia') + ' ich predávajúci.'
    : '4. Predávajúci ' + sg('vyhlasuje', 'vyhlasujú') + ', že ku dňu odovzdania ' + sg('nemá', 'nemajú') + ' nedoplatky na daniach, poplatkoch ani na platbách za energie a služby spojené s predmetom kúpy. Ak také nedoplatky ku dňu odovzdania existujú, ' + sg('uhradí', 'uhradia') + ' ich predávajúci.');

  // ───── IV. Kúpna cena ─────
  add('h', 'Článok IV – Kúpna cena a platobné podmienky');
  const price = d.price;
  const priceWords = price != null ? eurWordsSk(price) : null;
  add('p', `1. Zmluvné strany sa dohodli na kúpnej cene za predmet kúpy vo výške ${price != null ? `${formatNumber(price)} EUR` : `${DOTS} EUR`} (slovom: ${priceWords ? `${priceWords} eur` : `${DOTS} eur`}) (ďalej len „kúpna cena“).`);
  v('kúpna cena', price != null ? String(price) : null);
  const rest = price != null && d.deposit != null && d.deposit < price ? Math.round((price - d.deposit) * 100) / 100 : null;
  if (d.deposit != null) {
    const depWords = eurWordsSk(d.deposit);
    add('p', `2. Časť kúpnej ceny vo výške ${formatNumber(d.deposit)} EUR (slovom: ${depWords ? `${depWords} eur` : `${DOTS} eur`}) kupujúci zaplatil ako zálohu podľa dohody o rezervácii nehnuteľnosti zo dňa ${v('dátum rezervačnej dohody', F('reservation_date'), SHORT)}. Predávajúci potvrdzuje jej prijatie a záloha sa započítava na kúpnu cenu. Zvyšok kúpnej ceny vo výške ${rest != null ? `${formatNumber(rest)} EUR` : `${DOTS} EUR`}${rest != null && eurWordsSk(rest) ? ` (slovom: ${eurWordsSk(rest)} eur)` : ''} (ďalej len „zvyšok kúpnej ceny“) zaplatí kupujúci spôsobom podľa bodu 3.`);
    v('záloha', String(d.deposit));
  } else {
    add('p', `2. Kupujúci zaplatí kúpnu cenu spôsobom podľa bodu 3 (ak bola zaplatená záloha, uviesť ju a dátum rezervačnej dohody: ${DOTS}).`);
    manual.push('záloha a dátum rezervačnej dohody');
  }
  if (d.payment === 'uschova') {
    add('p', `3. Zvyšok kúpnej ceny kupujúci najneskôr do ${v('lehota uloženia do úschovy', F('escrow_deadline'), SHORT)} uloží do úschovy u ${F('escrow_agent') ? `${v('úschovník', F('escrow_agent'))}` : `${v('úschovník', null)} (advokát / notár / banka)`} (ďalej len „úschovník“) na základe samostatnej zmluvy o úschove, ktorú zmluvné strany uzavrú súčasne s touto zmluvou. Úschovník vyplatí zvyšok kúpnej ceny ${sg('predávajúcemu', 'predávajúcim')} na ${sg('jeho', 'ich')} účet IBAN ${v('IBAN predávajúceho', F('seller_iban'))} po splnení podmienok dohodnutých v zmluve o úschove, najmä po podaní návrhu na vklad vlastníckeho práva do katastra nehnuteľností a po predložení dokladu o jeho povolení.`);
  } else if (d.payment === 'uver') {
    const loan = F('loan_amount') ? Number(F('loan_amount')!.replace(/\s/g, '').replace(',', '.')) : null;
    const loanOk = loan != null && Number.isFinite(loan) && loan > 0;
    const own = loanOk && rest != null && loan < rest ? Math.round((rest - loan) * 100) / 100 : null;
    const eurTxt = (n: number | null, label: string) => v(label, n != null ? `${formatNumber(n)}` : null, DOTS);
    const bank = v('banka', F('bank'));
    const iban = F('seller_iban');
    add('p', `3. Zvyšok kúpnej ceny, resp. jeho časť vo výške ${eurTxt(loanOk ? loan : null, 'výška úveru')} EUR, zaplatí kupujúci z úveru poskytnutého bankou ${bank} (ďalej len „banka“) na základe zmluvy o úvere. Zvyšok kúpnej ceny vo výške ${eurTxt(own, 'vlastné zdroje')} EUR zaplatí kupujúci z vlastných zdrojov najneskôr do ${v('lehota vlastných zdrojov', F('own_funds_deadline'), SHORT)}. Banka vyplatí úver ${iban ? `na účet ${sg('predávajúceho', 'predávajúcich')} IBAN ${v('IBAN predávajúceho', iban)}` : `${v('IBAN predávajúceho', null)} (na účet ${sg('predávajúceho', 'predávajúcich')} IBAN ${DOTS} / do úschovy u ${DOTS})`} po splnení podmienok banky, najmä po podaní návrhu na vklad záložného práva v jej prospech.`);
    add('p', `4. Kupujúci sa zaväzuje najneskôr do ${v('lehota úverového prísľubu', F('loan_proof_deadline'), SHORT)} doložiť predávajúcemu písomné potvrdenie banky o schválení úveru (úverový prísľub). Predávajúci súhlasí so zriadením záložného práva v prospech banky na predmete kúpy na zabezpečenie úveru kupujúceho, ktoré sa do katastra nehnuteľností navrhne spolu s vkladom vlastníckeho práva kupujúceho, a poskytne banke potrebnú súčinnosť (najmä umožní obhliadku a ocenenie predmetu kúpy).`);
    add('p', `5. Ak banka úver neschváli alebo ho nevyplatí z dôvodu, ktorý nezavinil predávajúci, najneskôr do ${v('lehota na odstúpenie (dni)', F('loan_withdraw_days'), SHORT)} dní od podpisu zmluvy, je predávajúci aj kupujúci oprávnený od zmluvy odstúpiť písomným oznámením druhej strane. V takom prípade predávajúci vráti kupujúcemu zaplatenú zálohu do 7 dní od odstúpenia a žiadna zo zmluvných strán nemá voči druhej nárok na náhradu škody ani zmluvnú pokutu.`);
  } else {
    add('p', `3. Zvyšok kúpnej ceny zaplatí kupujúci bezhotovostným prevodom na účet ${sg('predávajúceho', 'predávajúcich')} vedený v ${v('banka predávajúceho', F('seller_bank'))}, IBAN ${v('IBAN predávajúceho', F('seller_iban'))}, najneskôr do ${v('lehota úhrady', F('payment_deadline'), SHORT)}. Zvyšok kúpnej ceny sa považuje za zaplatený dňom jeho pripísania na účet ${sg('predávajúceho', 'predávajúcich')}.`);
  }
  add('p', `${d.payment === 'uver' ? '6' : '4'}. Daň z príjmu z predaja predmetu kúpy a ďalšie povinnosti voči daňovému úradu si ${sg('vysporiada', 'vysporiadajú')} predávajúci ${sg('vo vlastnej', 'každý vo vlastnej')} zodpovednosti.`);

  // ───── V. Vklad ─────
  add('h', 'Článok V – Vklad do katastra a prechod vlastníckeho práva');
  add('p', '1. Vlastnícke právo k predmetu kúpy nadobudne kupujúci vkladom do katastra nehnuteľností. Právne účinky vkladu nastanú podľa § 133 Občianskeho zákonníka a zákona č. 162/1995 Z. z. (katastrálny zákon) k okamihu podania návrhu na vklad.');
  const fee = d.fee ?? 'kupujuci';
  const feeText = fee === 'predavajuci' ? 'predávajúci' : fee === 'polovica' ? 'obaja predávajúci a kupujúci rovným dielom' : 'kupujúci';
  const after = d.payment === 'uschova' ? 'uloženia zvyšku kúpnej ceny do úschovy' : d.payment === 'uver' ? 'schválenia úveru bankou' : 'úhrady kúpnej ceny';
  const by = F('filing_by');
  const filingTxt = by === 'kupujuci' ? 'podá kupujúci v mene zmluvných strán' : by === 'predavajuci' ? 'podá predávajúci v mene zmluvných strán' : by === 'spolocne' ? 'podajú zmluvné strany spoločne' : `podajú zmluvné strany spoločne, resp. ${DOTS} (kupujúci / predávajúci) v ich mene`;
  if (by) filled.push('kto podá návrh na vklad'); else manual.push('kto podá návrh na vklad');
  add('p', `2. Návrh na vklad vlastníckeho práva do katastra nehnuteľností ${filingTxt}, najneskôr do ${v('lehota na podanie návrhu na vklad (dni)', F('filing_days'), SHORT)} dní odo dňa ${after}. Správny poplatok za návrh na vklad hradí ${feeText}.`);
  add('p', `3. Zmluvné strany sa zaväzujú poskytnúť si súčinnosť potrebnú na vkladové konanie, najmä odstrániť prípadné nedostatky návrhu v lehote určenej okresným úradom. Ak katastrálny odbor návrh na vklad zamietne alebo konanie zastaví z dôvodu, ktorý nezavinil kupujúci, predávajúci ${sg('vráti', 'vrátia')} kupujúcemu už zaplatenú kúpnu cenu do 7 dní od doručenia rozhodnutia.`);
  add('p', '4. Podpisy zmluvných strán na tejto zmluve musia byť úradne osvedčené.');

  // ───── VI. Odovzdanie ─────
  add('h', 'Článok VI – Odovzdanie predmetu kúpy');
  add('p', `1. Predávajúci ${sg('odovzdá', 'odovzdajú')} predmet kúpy kupujúcemu najneskôr do ${v('lehota odovzdania', F('handover_days') ? `${F('handover_days')} dní` : null, SHORT)} ${d.payment === 'uschova' ? 'odo dňa vyplatenia kúpnej ceny z úschovy' : d.payment === 'uver' ? 'odo dňa vyplatenia úveru bankou' : 'odo dňa úhrady kúpnej ceny'}, a to spolu s kľúčmi, dokladmi k predmetu kúpy a v stave podľa čl. III bodu 3. O odovzdaní sa spíše preberací protokol so stavmi meračov energií a vody.`);
  add('p', `2. Náklady spojené s užívaním predmetu kúpy ${sg('znáša', 'znášajú')} do dňa odovzdania predávajúci a odo dňa odovzdania kupujúci. Zmluvné strany si súčinnosť pri odhlásení a prihlásení odberu energií a služieb poskytnú v preberacom protokole.`);
  add('p', '3. Nebezpečenstvo škody na predmete kúpy prechádza na kupujúceho dňom jeho odovzdania.');

  // ───── VII. Sprostredkovanie ─────
  const br = d.broker ?? DEFAULT_BROKER;
  add('h', 'Článok VII – Sprostredkovanie');
  add('p', `Zmluvné strany vyhlasujú, že kúpu predmetu kúpy sprostredkoval ${v('sprostredkovateľ', br.tradeName ?? br.name)}. Odmenu sprostredkovateľovi hradí ten, kto si sprostredkovanie objednal, podľa samostatnej zmluvy o sprostredkovaní; odmena nemá vplyv na práva a povinnosti zmluvných strán podľa tejto zmluvy.`);

  // ───── VIII. Záverečné ─────
  add('h', 'Článok VIII – Záverečné ustanovenia');
  add('p', '1. Zmluvu možno meniť len písomnými dodatkami podpísanými všetkými zmluvnými stranami. Právne vzťahy touto zmluvou neupravené sa spravujú Občianskym zákonníkom a súvisiacimi právnymi predpismi.');
  add('p', '2. Ak sa niektoré ustanovenie zmluvy ukáže ako neplatné alebo nevykonateľné, nemá to vplyv na platnosť ostatných ustanovení.');
  add('p', `3. Zmluva je vyhotovená v ${v('počet rovnopisov', F('copies'), '........')} rovnopisoch, z ktorých každá zmluvná strana dostane jeden a dva sú určené pre vkladové konanie na okresnom úrade, katastrálnom odbore.`);
  add('p', '4. Zmluva nadobúda platnosť dňom podpisu všetkými zmluvnými stranami a účinnosť dňom nasledujúcim po dni podania návrhu na vklad.');
  add('p', '5. Zmluvné strany vyhlasujú, že zmluvu uzatvárajú slobodne, vážne a určite, nie v tiesni ani za nápadne nevýhodných podmienok, že si ju prečítali, jej obsahu rozumejú a na znak súhlasu ju podpisujú.');
  add('p', '6. Zmluvné strany berú na vedomie, že ich osobné údaje v rozsahu nevyhnutnom na uzavretie a splnenie tejto zmluvy a na vkladové konanie sa spracúvajú podľa nariadenia (EÚ) 2016/679 (GDPR) a zákona č. 18/2018 Z. z.');

  // ───── Podpisy ─────
  const loc = signPlaceSk(d.signPlace, [f.muni, br.city]) ?? locativeSk(f.muni);
  add('p', `V ${v('miesto podpisu', loc, SHORT)} dňa ${v('dátum podpisu', d.signDate, SHORT)}`);
  const signs = [...sellers.map((s, i) => `${sellers.length > 1 ? `Predávajúci ${i + 1}` : 'Predávajúci'}\n${F(`seller${i + 1}_company`) ?? s.name}`), ...(bp ? ['Kupujúci 1\n' + (F('buyer_company') ?? F('buyer_name') ?? ''), 'Kupujúci 2\n' + (F('buyer2_company') ?? F('buyer2_name') ?? '')] : ['Kupujúci'])];
  add('sign', signs.join('\n\n'));
  if (bp) {
    const own = F('buyer_ownership');
    const share = F('buyer_share');
    const ownTxt = own === 'bsm' ? 'do bezpodielového spoluvlastníctva manželov' : own === 'podiel' ? `do podielového spoluvlastníctva${share ? `, každý v podiele ${share}` : ` v podieloch ${DOTS}`}` : `do spoluvlastníctva (bezpodielového manželov / podielového) ${DOTS}`;
    if (!own) manual.push('forma spoluvlastníctva kupujúcich');
    else filled.push('forma spoluvlastníctva kupujúcich');
    for (const x of b) if (x.t !== 'sign') x.text = buyersPlural(x.text, ownTxt);
  }
  return { blocks: b, filled, manual: [...new Set(manual.filter((m) => !filled.includes(m)))] };
}

/** Text kúpnej zmluvy pre dvoch kupujúcich: slovesá, zámená a pády v množnom čísle. Poradie náhrad je dôležité. */
export function buyersPlural(t: string, ownTxt: string): string {
  return t
    .replace(/kupujúcemu do výlučného vlastníctva/g, `kupujúcim ${ownTxt}`)
    .replace(/kupujúci predmet kúpy( v tomto rozsahu)? od ([^ ]+) kupuje a zaväzuje sa zaplatiť/g, 'kupujúci predmet kúpy$1 od $2 kupujú a zaväzujú sa zaplatiť')
    .replace(/^3\. Kupujúci vyhlasuje, že sa s predmetom kúpy oboznámil obhliadkou, pozná jeho stav a s ohľadom na stav a na kúpnu cenu ho kupuje tak, ako stojí a leží, a že voči jeho stavu nemá výhrady\./, '3. Kupujúci vyhlasujú, že sa s predmetom kúpy oboznámili obhliadkou, poznajú jeho stav a s ohľadom na stav a na kúpnu cenu ho kupujú tak, ako stojí a leží, a že voči jeho stavu nemajú výhrady.')
    .replace(/kupujúci zaplatil ako zálohu/g, 'kupujúci zaplatili ako zálohu')
    .replace(/zaplatí kupujúci/g, 'zaplatia kupujúci')
    .replace(/Kupujúci zaplatí kúpnu cenu/g, 'Kupujúci zaplatia kúpnu cenu')
    .replace(/kupujúci najneskôr do (.+?) uloží do úschovy/g, 'kupujúci najneskôr do $1 uložia do úschovy')
    .replace(/Kupujúci sa zaväzuje najneskôr/g, 'Kupujúci sa zaväzujú najneskôr')
    .replace(/úveru kupujúceho/g, 'úveru kupujúcich')
    .replace(/vlastníckeho práva kupujúceho/g, 'vlastníckeho práva kupujúcich')
    .replace(/nadobudne kupujúci vkladom/g, 'nadobudnú kupujúci vkladom')
    .replace(/podá kupujúci v mene/g, 'podajú kupujúci v mene')
    .replace(/nezavinil kupujúci/g, 'nezavinili kupujúci')
    .replace(/kupujúcemu už zaplatenú/g, 'kupujúcim už zaplatenú')
    .replace(/kupujúcemu najneskôr do/g, 'kupujúcim najneskôr do')
    .replace(/prechádza na kupujúceho dňom jeho odovzdania/g, 'prechádza na kupujúcich dňom ich odovzdania')
    .replace(/(predávajúci vráti|predávajúci vrátia) kupujúcemu/g, '$1 kupujúcim');
}

/** Rovnaký text ako Markdown (na kontrolu právnikom pred nasadením). */
export function purchaseMarkdown(blocks: Block[]): string {
  return blocks.map((x) => {
    if (x.t === 'title') return `# ${x.text}`;
    if (x.t === 'sub') return `*${x.text}*`;
    if (x.t === 'h') return `## ${x.text}`;
    if (x.t === 'li') return `- ${x.text}`;
    if (x.t === 'sign') return x.text.replace(/\n/g, '  \n');
    return x.text;
  }).join('\n\n') + '\n';
}

// ───────── Word ─────────

const run = (text: string, bold = false, size?: number) =>
  `<w:r><w:rPr>${bold ? '<w:b/>' : ''}${size ? `<w:sz w:val="${size}"/>` : ''}</w:rPr><w:t xml:space="preserve">${encode(text)}</w:t></w:r>`;
const para = (inner: string, ppr = '') => `<w:p><w:pPr>${ppr}</w:pPr>${inner}</w:p>`;

function blockXml(x: Block): string {
  switch (x.t) {
    case 'title': return para(run(x.text, true, 32), '<w:spacing w:before="0" w:after="120"/><w:jc w:val="center"/>');
    case 'sub': return para(run(x.text, false, 20), '<w:spacing w:after="240"/><w:jc w:val="center"/>');
    case 'h': return para(run(x.text, true, 24), '<w:keepNext/><w:spacing w:before="280" w:after="120"/><w:jc w:val="center"/>');
    case 'li': return para(run(x.text), '<w:spacing w:after="80"/><w:ind w:left="567"/><w:jc w:val="both"/>');
    case 'sign': {
      const parts = x.text.split('\n\n').map((p) => p.split('\n'));
      const cell = (lines: string[]) => `<w:tc><w:tcPr><w:tcW w:w="4500" w:type="dxa"/></w:tcPr>${para(run('______________________________'), '<w:spacing w:before="720" w:after="0"/>')}${lines.map((l) => para(run(l), '<w:spacing w:after="0"/>')).join('')}</w:tc>`;
      const rows: string[] = [];
      for (let i = 0; i < parts.length; i += 2) rows.push(`<w:tr>${cell(parts[i]!)}${parts[i + 1] ? cell(parts[i + 1]!) : '<w:tc><w:tcPr><w:tcW w:w="4500" w:type="dxa"/></w:tcPr><w:p/></w:tc>'}</w:tr>`);
      return `<w:tbl><w:tblPr><w:tblW w:w="9000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="4500"/><w:gridCol w:w="4500"/></w:tblGrid>${rows.join('')}</w:tbl>`;
    }
    default: return para(run(x.text), '<w:spacing w:after="120"/><w:jc w:val="both"/>');
  }
}

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

/** Minimálny platný .docx (A4, Arial 11 pt) zo zoznamu blokov. */
export function purchaseDocx(blocks: Block[]): Uint8Array {
  const body = blocks.map(blockXml).join('');
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="22"/><w:lang w:val="sk-SK"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`;
  const types = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
  return zipSync({
    '[Content_Types].xml': strToU8(types), '_rels/.rels': strToU8(rels),
    'word/document.xml': strToU8(document), 'word/styles.xml': strToU8(styles), 'word/_rels/document.xml.rels': strToU8(docRels),
  });
}
