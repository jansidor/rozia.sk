/**
 * Polia zmlúv a dokumentov generovaných z kódu (kúpna a nájomná zmluva, plnomocenstvá, záznam o obhliadke, žiadosť o ÚPI).
 * Čistý modul (bez siete a databázy): katalóg polí, zber hodnôt s pôvodom (LV, pracovný list, nábor, obchod, hlas, ručne),
 * zisťovanie konfliktov a prevod odoslaného formulára na vstup generátorov.
 *
 * Zásady:
 *  - Každá hodnota má pôvod. Ak sa dva zdroje líšia, pole ostane prázdne a maklér vyberie; Rozia nehádže.
 *  - Rodné čísla (pole `sensitive`) sa nikdy nečítajú z hlasu, nikam sa neukladajú ani nelogujú, vložia sa len do Wordu.
 *  - IBAN sa tiež nečíta z hlasu (prepis maže dlhé rady číslic), len ručne.
 *  - Čo nemá zdroj, ostane viditeľne prázdne (bodky vo Worde).
 */
import { locativeSk, titleCase } from './sk-locative';
import type { StoredLv } from './lv';
import { ALL_PROPERTY_DEFS, propertyCands, propertyDefs, type PropWs } from './property-fields';

/** 2027-05-31 → „31. 5. 2027“; neplatný vstup → null (kópia z contract.ts, aby modul zostal bez závislostí pre prehliadač). */
export function skDate(v: string | null | undefined): string | null {
  const mm = (v ?? '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!mm) return null;
  const [y, mo, dd] = [Number(mm[1]), Number(mm[2]), Number(mm[3])];
  const dt = new Date(Date.UTC(y, mo - 1, dd));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== dd || y < 1900 || y > 2100) return null;
  return `${dd}. ${mo}. ${y}`;
}

export type Source = 'lv' | 'pracovny-list' | 'nabor' | 'obchod' | 'klient' | 'kancelaria' | 'hlas' | 'predvolene' | 'rucne' | 'doklad' | 'predosly';
export const SOURCE_LABEL: Record<Source, string> = {
  lv: 'z LV', 'pracovny-list': 'z pracovného listu', nabor: 'z náboru', obchod: 'z obchodu', klient: 'od klienta', kancelaria: 'z kancelárie',
  hlas: 'z nahrávky', predvolene: 'predvolené', rucne: 'zadané ručne', doklad: 'z fotky občianskeho', predosly: 'z predošlého dokumentu',
};

export type DocKey = 'zmluva' | 'rezervacia' | 'protokol' | 'kupna' | 'najom' | 'plnomocenstvo-energie' | 'plnomocenstvo-prevod' | 'obhliadka' | 'upi';
export const DOC_KEYS: readonly DocKey[] = ['zmluva', 'rezervacia', 'protokol', 'kupna', 'najom', 'plnomocenstvo-energie', 'plnomocenstvo-prevod', 'obhliadka', 'upi'];
export const isDocKey = (v: unknown): v is DocKey => typeof v === 'string' && (DOC_KEYS as readonly string[]).includes(v);

export type FieldKind = 'text' | 'date' | 'money' | 'number' | 'int' | 'time' | 'choice';
export interface FieldDef {
  key: string;
  /** Najväčšia dĺžka textu (predvolene 200; ťarchy a poznámky majú viac). */
  max?: number;
  label: string;
  kind: FieldKind;
  group: string;
  options?: { v: string; l: string }[];
  /** Rodné číslo a pod.: len ručne, len do Wordu; nikdy z hlasu. */
  sensitive?: boolean;
  /** Pole smie vyplniť hlas (nahrávka alebo vložený prepis). */
  voice?: boolean;
  /** Pole sa zobrazí a použije len pri takej hodnote iného poľa. */
  when?: { key: string; in: string[] };
  hint?: string;
  placeholder?: string;
  /** Rýchly výber z bežných hodnôt (klepnutím sa vloží do poľa); nič sa nepredvypĺňa. */
  suggest?: string[];
  /** Dátum: chipy „o N dní“ od dnes (alebo od iného poľa v `from`); `months` pre nájom „o N mesiacov“. */
  suggestDate?: { days?: number[]; months?: number[]; from?: string; clear?: string };
}
export interface Cand { value: string; source: Source }
export interface Row { def: FieldDef; cands: Cand[] }

export const LONG = 4000;
const MARITAL = ['slobodný / slobodná', 'ženatý / vydatá', 'rozvedený / rozvedená', 'vdovec / vdova'];
const CITIZEN = ['slovenská', 'česká', 'poľská', 'maďarská', 'ukrajinská'];
const SUPPLIERS: Record<string, string[]> = {
  water: ['Stredoslovenská vodárenská prevádzkovateľská spoločnosť, a.s.', 'Západoslovenská vodárenská spoločnosť, a.s.', 'Východoslovenská vodárenská spoločnosť, a.s.', 'Bratislavská vodárenská spoločnosť, a.s.'],
  electricity: ['Stredoslovenská distribučná, a.s.', 'Západoslovenská distribučná, a.s.', 'Východoslovenská distribučná, a.s.', 'ZSE Energia, a.s.', 'SSE, a.s.', 'VSE, a.s.'],
  gas: ['SPP – distribúcia, a.s.', 'Slovenský plynárenský priemysel, a.s.'],
  waste: ['Mestský odvoz odpadu', 'Obecný odvoz odpadu'],
};
const PAYMENT = [{ v: 'uschova', l: 'Do úschovy (advokát, notár, banka)' }, { v: 'ucet', l: 'Priamo na účet predávajúceho' }, { v: 'uver', l: 'Z úveru (hypotéka)' }];
const FEE = [{ v: 'kupujuci', l: 'Kupujúci' }, { v: 'predavajuci', l: 'Predávajúci' }, { v: 'polovica', l: 'Polovicu každý' }];
const FILING = [{ v: 'kupujuci', l: 'Kupujúci' }, { v: 'predavajuci', l: 'Predávajúci' }, { v: 'spolocne', l: 'Spoločne' }];

const t = (key: string, label: string, group: string, o: Partial<FieldDef> = {}): FieldDef => ({ key, label, kind: 'text', group, ...o });
const d = (key: string, label: string, group: string, o: Partial<FieldDef> = {}): FieldDef => ({ key, label, kind: 'date', group, ...o });
const m = (key: string, label: string, group: string, o: Partial<FieldDef> = {}): FieldDef => ({ key, label, kind: 'money', group, ...o });
const n = (key: string, label: string, group: string, o: Partial<FieldDef> = {}): FieldDef => ({ key, label, kind: 'int', group, ...o });
const c = (key: string, label: string, group: string, options: { v: string; l: string }[], o: Partial<FieldDef> = {}): FieldDef => ({ key, label, kind: 'choice', group, options, ...o });

/** Firma alebo SZČO ako strana (prázdne obchodné meno = fyzická osoba, polia osoby platia). */
const COMPANY = (prefix: string, who: string): FieldDef[] => {
  const g = `${who} – firma alebo SZČO`;
  return [
    t(`${prefix}_company`, 'Obchodné meno', g, { voice: true, hint: 'Vyplňte len ak je stranou firma alebo SZČO. Údaje o osobe (dátum narodenia, rodné číslo…) sa potom nepoužijú.' }),
    t(`${prefix}_ico`, 'IČO', g, { voice: true }),
    t(`${prefix}_seat`, 'Sídlo / miesto podnikania', g, { voice: true }),
    t(`${prefix}_register`, 'Zápis v registri', g, { voice: true, placeholder: 'Obchodný register OS Žilina, oddiel Sro, vložka 123/L alebo Živnostenský register' }),
    t(`${prefix}_rep`, 'Zastúpená (meno a funkcia)', g, { voice: true, hint: 'Pri SZČO prázdne.' }),
  ];
};

/** Druhý kupujúci (manžel/ka alebo spoluvlastník): všetko voliteľné, prázdne meno = jediný kupujúci. */
const BUYER2 = (g: string): FieldDef[] => [
  c('buyer_ownership', 'Forma nadobudnutia (len pri dvoch kupujúcich)', g, [{ v: 'bsm', l: 'Bezpodielové spoluvlastníctvo manželov' }, { v: 'podiel', l: 'Podielové spoluvlastníctvo' }], { voice: true }),
  t('buyer_share', 'Podiel každého kupujúceho', g, { voice: true, placeholder: '1/1 alebo 1/2', hint: 'Jediný kupujúci: 1/1. Pri dvoch s podielovým spoluvlastníctvom napr. 1/2.' }),
  t('buyer2_name', 'Druhý kupujúci: meno a priezvisko', g, { voice: true, hint: 'Vyplňte len ak kupujú dvaja (napr. manželia).' }),
  d('buyer2_birth', 'Druhý kupujúci: dátum narodenia', g, { voice: true }),
  t('buyer2_rc', 'Druhý kupujúci: rodné číslo', g, { sensitive: true, hint: 'Len do Wordu, Rozia ho neukladá.' }),
  t('buyer2_citizenship', 'Druhý kupujúci: štátna príslušnosť', g, { voice: true, suggest: CITIZEN }),
  t('buyer2_marital', 'Druhý kupujúci: rodinný stav', g, { voice: true, suggest: MARITAL }),
  t('buyer2_address', 'Druhý kupujúci: trvalý pobyt', g, { voice: true }),
  t('buyer2_email', 'Druhý kupujúci: e-mail', g, { voice: true }),
  t('buyer2_phone', 'Druhý kupujúci: telefón', g, { voice: true }),
  ...COMPANY('buyer', 'Kupujúci'),
  ...COMPANY('buyer2', 'Druhý kupujúci'),
];

const SIGN = (g = 'Podpis'): FieldDef[] => [
  t('sign_place', 'Miesto podpisu (6. pád)', g, { placeholder: 'Ružomberku' }),
  d('sign_date', 'Dátum podpisu', g),
];

/** Strana, ktorá sa v zmluve opisuje osobitne: predávajúci/prenajímateľ podľa počtu (rodné číslo, štátna príslušnosť, stav). */
const sellerFields = (count: number, names: string[], lease: boolean, word?: string): FieldDef[] =>
  Array.from({ length: Math.max(1, count) }, (_, i) => {
    const who = `${word ?? (lease ? 'Prenajímateľ' : 'Predávajúci')}${count > 1 ? ` ${i + 1}` : ''}${names[i] ? ` (${names[i]})` : ''}`;
    return [
      t(`seller${i + 1}_rc`, 'Rodné číslo', who, { sensitive: true, hint: 'Len do Wordu, Rozia ho neukladá.' }),
      t(`seller${i + 1}_citizenship`, 'Štátna príslušnosť', who, { voice: true, suggest: CITIZEN }),
      ...(word ? [t(`seller${i + 1}_doc`, 'Druh a číslo dokladu totožnosti', who, { sensitive: true, hint: 'Len do Wordu, Rozia ho neukladá.' })] : []),
      ...(lease ? [] : [t(`seller${i + 1}_marital`, 'Rodinný stav', who, { voice: true, suggest: MARITAL })]),
      ...COMPANY(`seller${i + 1}`, who),
    ];
  }).flat();

type FieldOpts = { sellerCount?: number; sellerNames?: string[]; kind?: string | null; transaction?: string | null };

/** Polia dokumentu a pri každom aj popis nehnuteľnosti (obec, parcely, LV, súpisné číslo…) podľa druhu nehnuteľnosti. */
export function fieldsFor(doc: DocKey, o: FieldOpts = {}): FieldDef[] {
  return [...baseFieldsFor(doc, o), ...(doc === 'obhliadka' ? [] : propertyDefs(o.kind))];
}

function baseFieldsFor(doc: DocKey, o: FieldOpts): FieldDef[] {
  const sc = o.sellerCount ?? 1;
  const sn = o.sellerNames ?? [];
  switch (doc) {
    case 'zmluva': return [
      ...SIGN(),
      ...COMPANY('seller1', 'Klient'),
      c('kind', 'Druh zmluvy', 'Zmluva', [{ v: 'exkluzivna', l: 'Exkluzívna (výhradná)' }, { v: 'neexkluzivna', l: 'Neexkluzívna' }], { voice: true }),
      c('place', 'Kde sa podpisuje', 'Zmluva', [{ v: 'mimo-priestorov', l: 'Mimo kancelárie (u klienta)' }, { v: 'v-priestoroch', l: 'V kancelárii' }], { voice: true }),
      m('price', o.transaction === 'prenajom' ? 'Požadované nájomné (EUR)' : 'Požadovaná cena (EUR)', 'Zmluva', { voice: true }),
      ...(o.transaction === 'prenajom'
        ? [m('commission_eur', 'Provízia pevnou sumou (EUR)', 'Zmluva', { voice: true }), m('services', 'Preddavok na služby a energie mesačne (EUR)', 'Zmluva', { voice: true })]
        : [{ key: 'commission_pct', label: 'Provízia v % z ceny', kind: 'number' as const, group: 'Zmluva', voice: true }]),
      d('valid_until', 'Platnosť zmluvy do', 'Zmluva', { voice: true }),
      ...(o.kind === 'byt' ? [t('floor', 'Poschodie bytu', 'Nehnuteľnosť (opis v zmluve)', { voice: true, hint: 'Ak sa LV a pracovný list líšia, vyberte správne.' })] : []),
    ];
    case 'rezervacia': return [
      ...SIGN(),
      c('model', 'Druh dohody', 'Dohoda', [{ v: 'express', l: 'Expres dohoda (dvojstranná + sprostredkovateľ)' }, { v: 'trojdohoda', l: 'Trojdohoda (úschova zálohy, splátky ceny)' }], { voice: true }),
      m('price', 'Kúpna cena (EUR)', 'Dohoda', { voice: true }),
      m('deposit', 'Záloha (EUR)', 'Dohoda', { voice: true }),
      ...(o.kind === 'byt' ? [t('floor', 'Poschodie bytu', 'Nehnuteľnosť', { hint: 'Ak sa LV a pracovný list líšia, vyberte správne.' })] : []),
      { key: 'area', label: 'Výmera bytu / nehnuteľnosti (m²)', kind: 'number', group: 'Nehnuteľnosť', hint: 'Ak ju LV neuvádza, berie sa z náboru alebo pracovného listu.' },
      d('deadline', 'Kúpna zmluva najneskôr do', 'Dohoda', { voice: true, suggestDate: { days: [14, 30, 60, 90] } }),
      t('sign_notary', 'Notár, u ktorého sa podpíše kúpna zmluva (JUDr.)', 'Podpis kúpnej zmluvy', { voice: true, hint: 'Podpis je v posledný deň lehoty o 11:00 hod.' }),
      t('sign_notary_street', 'Ulica notárskeho úradu', 'Podpis kúpnej zmluvy', { voice: true }),
      t('sign_notary_city', 'Mesto notárskeho úradu', 'Podpis kúpnej zmluvy', { voice: true }),
      t('notary_name', 'Notár (notárska úschova)', 'Dohoda', { voice: true, when: { key: 'model', in: ['trojdohoda'] } }),
      { key: 'encumbrances', label: 'Ťarchy (časť C LV)', kind: 'text', group: 'Nehnuteľnosť', voice: true, hint: 'Napíšte „žiadne“, ak LV nemá žiadne ťarchy.' },
      t('manager_name', 'Správa bytového domu', 'Nehnuteľnosť', { voice: true }),
      ...(o.kind === 'byt' ? [t('flat_desc', 'Opis bytu (izby, kuchyňa, kúpeľňa, balkón, pivnica…)', 'Nehnuteľnosť', { voice: true, max: 400, hint: 'Z pracovného listu je počet izieb a exteriér. Kuchyňu a kúpeľňu doplňte alebo nadiktujte.' })] : []),
      ...sellerFields(sc, sn, false).filter((f) => !f.key.endsWith('_citizenship')),
      t('buyer_name', 'Meno a priezvisko', 'Budúci kupujúci', { voice: true }),
      t('buyer_birth_name', 'Rodné priezvisko', 'Budúci kupujúci', { voice: true }),
      d('buyer_birth', 'Dátum narodenia', 'Budúci kupujúci', { voice: true }),
      t('buyer_rc', 'Rodné číslo', 'Budúci kupujúci', { sensitive: true, hint: 'Len do Wordu, Rozia ho neukladá.' }),
      t('buyer_address', 'Trvalý pobyt', 'Budúci kupujúci', { voice: true }),
      t('buyer_marital', 'Rodinný stav', 'Budúci kupujúci', { voice: true, suggest: MARITAL }),
      t('buyer_email', 'E-mail', 'Budúci kupujúci', { voice: true }),
      t('buyer_phone', 'Telefón', 'Budúci kupujúci', { voice: true }),
      t('buyer_share', 'Podiel kupujúceho', 'Budúci kupujúci', { voice: true, placeholder: '1/1 alebo 1/2', hint: 'Jediný kupujúci: 1/1. Viac kupujúcich s rovnakým podielom: napr. 1/2. Prázdne = vo Worde ostane voľba.' }),
      c('seller2_relation', 'Vzťah druhého predávajúceho (expres dohoda)', 'Budúci predávajúci', [{ v: 'manžel/ka', l: 'Manžel/ka' }, { v: 'exmanžel/ka', l: 'Exmanžel/ka' }, { v: 'spoluvlastník', l: 'Spoluvlastník' }], { voice: true, when: { key: 'model', in: ['express'] } }),
      t('buyer2_name', 'Druhý kupujúci: meno a priezvisko', 'Budúci kupujúci', { voice: true, hint: 'Vyplňte len ak kupujú dvaja (napr. manželia).' }),
      t('buyer2_birth_name', 'Druhý kupujúci: rodné priezvisko', 'Budúci kupujúci', { voice: true }),
      d('buyer2_birth', 'Druhý kupujúci: dátum narodenia', 'Budúci kupujúci', { voice: true }),
      t('buyer2_rc', 'Druhý kupujúci: rodné číslo', 'Budúci kupujúci', { sensitive: true, hint: 'Len do Wordu, Rozia ho neukladá.' }),
      t('buyer2_address', 'Druhý kupujúci: trvalý pobyt', 'Budúci kupujúci', { voice: true }),
      t('buyer2_marital', 'Druhý kupujúci: rodinný stav', 'Budúci kupujúci', { voice: true, suggest: MARITAL }),
      t('buyer2_email', 'Druhý kupujúci: e-mail', 'Budúci kupujúci', { voice: true }),
      t('buyer2_phone', 'Druhý kupujúci: telefón', 'Budúci kupujúci', { voice: true }),
      ...COMPANY('buyer', 'Budúci kupujúci'),
      ...COMPANY('buyer2', 'Druhý budúci kupujúci'),
    ];
    case 'protokol': return [
      ...SIGN(),
      ...COMPANY('seller1', 'Predávajúci'),
      ...COMPANY('buyer', 'Kupujúci'),
      t('buyer_name', 'Kupujúci (meno a priezvisko)', 'Preberanie', { voice: true }),
      t('buyer_address', 'Adresa kupujúceho', 'Preberanie', { voice: true }),
      ...COMPANY('buyer2', 'Druhý kupujúci'),
      t('buyer2_name', 'Druhý kupujúci (meno a priezvisko)', 'Preberanie', { voice: true, hint: 'Len ak preberajú dvaja.' }),
      t('buyer2_address', 'Adresa druhého kupujúceho', 'Preberanie', { voice: true }),
      t('meter_electricity', 'Elektrina: stav merača', 'Stavy meračov', { voice: true }),
      t('meter_electricity_no', 'Elektrina: číslo merača', 'Stavy meračov', { sensitive: true, hint: 'Číslo z merača. Z nahrávky sa nedopĺňa, píše sa ručne.' }),
      t('meter_electricity_note', 'Elektrina: poznámka', 'Stavy meračov', { voice: true }),
      t('meter_gas', 'Plyn: stav merača', 'Stavy meračov', { voice: true }),
      t('meter_gas_no', 'Plyn: číslo merača', 'Stavy meračov', { sensitive: true, hint: 'Číslo z merača. Z nahrávky sa nedopĺňa, píše sa ručne.' }),
      t('meter_gas_note', 'Plyn: poznámka', 'Stavy meračov', { voice: true }),
      t('meter_water_cold', 'Voda studená: stav merača', 'Stavy meračov', { voice: true }),
      t('meter_water_cold_no', 'Voda studená: číslo merača', 'Stavy meračov', { sensitive: true, hint: 'Číslo z merača. Z nahrávky sa nedopĺňa, píše sa ručne.' }),
      t('meter_water_cold_note', 'Voda studená: poznámka', 'Stavy meračov', { voice: true }),
      t('meter_water_hot', 'Voda teplá: stav merača', 'Stavy meračov', { voice: true }),
      t('meter_water_hot_no', 'Voda teplá: číslo merača', 'Stavy meračov', { sensitive: true, hint: 'Číslo z merača. Z nahrávky sa nedopĺňa, píše sa ručne.' }),
      t('meter_water_hot_note', 'Voda teplá: poznámka', 'Stavy meračov', { voice: true }),
      n('keys_main', 'Kľúče od bytu / domu (ks)', 'Kľúče', { voice: true }),
      n('keys_gate', 'Kľúče od brány (ks)', 'Kľúče', { voice: true }),
      n('keys_cellar', 'Kľúče od pivnice (ks)', 'Kľúče', { voice: true }),
      n('keys_mailbox', 'Kľúče od schránky (ks)', 'Kľúče', { voice: true }),
      t('notes', 'Poznámky k stavu nehnuteľnosti', 'Poznámky', { voice: true }),
    ];
    case 'kupna': return [
      ...SIGN(),
      m('price', 'Kúpna cena (EUR)', 'Cena a úhrada', { voice: true }),
      ...(o.kind === 'byt' ? [t('floor', 'Poschodie bytu', 'Cena a úhrada', { hint: 'Ak sa LV a pracovný list líšia, vyberte správne.' }), t('flat_desc', 'Opis bytu a príslušenstvo (izby, kúpeľňa, pivnica…)', 'Cena a úhrada', { voice: true, max: 400, hint: 'Z pracovného listu je počet izieb a doplnky. Kúpeľňu, pivnicu a podobne doplňte alebo nadiktujte.' })] : o.kind === 'dom' ? [t('flat_desc', 'Príslušenstvo domu (garáž, pivnica, studňa…)', 'Cena a úhrada', { voice: true, max: 400, hint: 'Z pracovného listu sú izby, garáž a súčasti domu. Ostatné doplňte alebo nadiktujte.' })] : []),
      { key: 'area', label: 'Výmera (m²)', kind: 'number', group: 'Cena a úhrada', hint: 'Do zmluvy ide výmera z LV, ak ju LV obsahuje.' },
      m('deposit', 'Záloha zaplatená podľa rezervačnej dohody (EUR)', 'Cena a úhrada', { voice: true }),
      d('reservation_date', 'Dátum rezervačnej dohody', 'Cena a úhrada', { voice: true }),
      c('payment', 'Úhrada zvyšku ceny', 'Cena a úhrada', PAYMENT, { voice: true }),
      t('escrow_agent', 'Úschovník (advokát, notár, banka)', 'Cena a úhrada', { voice: true, when: { key: 'payment', in: ['uschova'] } }),
      d('escrow_deadline', 'Kupujúci uloží do úschovy najneskôr do', 'Cena a úhrada', { voice: true, suggestDate: { days: [14, 30, 60, 90] }, when: { key: 'payment', in: ['uschova'] } }),
      t('seller_bank', 'Banka predávajúceho', 'Cena a úhrada', { when: { key: 'payment', in: ['ucet'] }, voice: true }),
      t('seller_iban', 'IBAN predávajúceho', 'Cena a úhrada', { when: { key: 'payment', in: ['uschova', 'ucet', 'uver'] }, hint: 'IBAN sa z nahrávky nečíta, zadajte ho ručne.' }),
      d('payment_deadline', 'Zaplatenie najneskôr do', 'Cena a úhrada', { voice: true, suggestDate: { days: [14, 30, 60, 90] }, when: { key: 'payment', in: ['ucet'] } }),
      t('bank', 'Banka kupujúceho (úver)', 'Cena a úhrada', { voice: true, when: { key: 'payment', in: ['uver'] } }),
      m('loan_amount', 'Výška úveru (EUR)', 'Cena a úhrada', { voice: true, when: { key: 'payment', in: ['uver'] } }),
      d('own_funds_deadline', 'Vlastné zdroje najneskôr do', 'Cena a úhrada', { voice: true, suggestDate: { days: [14, 30, 60, 90] }, when: { key: 'payment', in: ['uver'] } }),
      d('loan_proof_deadline', 'Úverový prísľub najneskôr do', 'Cena a úhrada', { voice: true, suggestDate: { days: [14, 30, 60, 90] }, when: { key: 'payment', in: ['uver'] } }),
      n('loan_withdraw_days', 'Lehota na odstúpenie pri neschválení úveru (dni)', 'Cena a úhrada', { voice: true, suggest: ['7', '14', '30'], when: { key: 'payment', in: ['uver'] } }),
      c('fee', 'Správny poplatok za vklad hradí', 'Vklad a odovzdanie', FEE, { voice: true }),
      c('filing_by', 'Návrh na vklad podá', 'Vklad a odovzdanie', FILING, { voice: true }),
      n('filing_days', 'Lehota na podanie návrhu na vklad (dni)', 'Vklad a odovzdanie', { voice: true, suggest: ['5', '10', '15', '30'] }),
      n('handover_days', 'Odovzdanie nehnuteľnosti do (dni)', 'Vklad a odovzdanie', { voice: true, suggest: ['5', '10', '15', '30'] }),
      n('copies', 'Počet rovnopisov', 'Vklad a odovzdanie'),
      { key: 'encumbrances', label: 'Ťarchy na nehnuteľnosti (časť C LV)', kind: 'text', max: LONG, group: 'Ťarchy', voice: true, hint: 'Napíšte „žiadne“, ak LV nemá žiadne ťarchy.' },
      ...sellerFields(sc, sn, false),
      t('buyer_name', 'Meno a priezvisko', 'Kupujúci', { voice: true }),
      d('buyer_birth', 'Dátum narodenia', 'Kupujúci', { voice: true }),
      t('buyer_rc', 'Rodné číslo', 'Kupujúci', { sensitive: true, hint: 'Len do Wordu, Rozia ho neukladá.' }),
      t('buyer_citizenship', 'Štátna príslušnosť', 'Kupujúci', { voice: true, suggest: CITIZEN }),
      t('buyer_marital', 'Rodinný stav', 'Kupujúci', { voice: true, suggest: MARITAL }),
      t('buyer_address', 'Trvalý pobyt', 'Kupujúci', { voice: true }),
      t('buyer_email', 'E-mail', 'Kupujúci', { voice: true }),
      t('buyer_phone', 'Telefón', 'Kupujúci', { voice: true }),
      ...BUYER2('Kupujúci'),
    ];
    case 'najom': return [
      ...SIGN(),
      m('rent', 'Nájomné mesačne (EUR)', 'Nájom', { voice: true }),
      ...(o.kind === 'byt' ? [t('floor', 'Poschodie bytu', 'Nájom', { hint: 'Ak sa LV a pracovný list líšia, vyberte správne.' })] : []),
      m('services', 'Preddavok na služby mesačne (EUR)', 'Nájom', { voice: true }),
      m('deposit', 'Zábezpeka (EUR)', 'Nájom', { voice: true }),
      d('start', 'Nájom od', 'Nájom', { voice: true, suggestDate: { days: [0, 7, 14, 30] } }),
      d('end', 'Nájom do (prázdne = na neurčitý čas)', 'Nájom', { voice: true, suggestDate: { months: [6, 12, 24, 36], from: 'start', clear: 'Na neurčitý čas' } }),
      n('pay_day', 'Nájomné splatné do (deň v mesiaci)', 'Nájom', { voice: true }),
      t('lessor_iban', 'IBAN prenajímateľa', 'Nájom', { hint: 'IBAN sa z nahrávky nečíta, zadajte ho ručne.' }),
      t('var_symbol', 'Variabilný symbol', 'Nájom'),
      n('notice_months', 'Výpovedná doba (mesiace)', 'Nájom', { voice: true, suggest: ['1', '2', '3'] }),
      c('smoking', 'Fajčenie v byte', 'Nájom', [{ v: 'zakazane', l: 'Zakázané' }, { v: 'dovolene', l: 'Dovolené' }], { voice: true }),
      n('copies', 'Počet rovnopisov', 'Nájom'),
      { key: 'encumbrances', label: 'Ťarchy a práva tretích osôb (časť C LV)', kind: 'text', max: LONG, group: 'Ťarchy', voice: true, hint: 'Napíšte „žiadne“, ak LV nemá žiadne ťarchy.' },
      ...sellerFields(sc, sn, true),
      t('tenant_name', 'Meno a priezvisko', 'Nájomca', { voice: true }),
      d('tenant_birth', 'Dátum narodenia', 'Nájomca', { voice: true }),
      t('tenant_rc', 'Rodné číslo', 'Nájomca', { sensitive: true, hint: 'Len do Wordu, Rozia ho neukladá.' }),
      t('tenant_citizenship', 'Štátna príslušnosť', 'Nájomca', { voice: true, suggest: CITIZEN }),
      t('tenant_doc', 'Druh a číslo dokladu totožnosti', 'Nájomca', { sensitive: true, hint: 'Len do Wordu, Rozia ho neukladá.' }),
      t('tenant_address', 'Trvalý pobyt', 'Nájomca', { voice: true }),
      t('tenant_email', 'E-mail', 'Nájomca', { voice: true }),
      t('tenant_phone', 'Telefón', 'Nájomca', { voice: true }),
      ...COMPANY('tenant', 'Nájomca'),
      t('tenant2_name', 'Druhý nájomca: meno a priezvisko', 'Druhý nájomca', { voice: true, hint: 'Vyplňte len ak si byt prenajímajú dvaja (napr. manželia).' }),
      d('tenant2_birth', 'Druhý nájomca: dátum narodenia', 'Druhý nájomca', { voice: true }),
      t('tenant2_rc', 'Druhý nájomca: rodné číslo', 'Druhý nájomca', { sensitive: true, hint: 'Len do Wordu, Rozia ho neukladá.' }),
      t('tenant2_citizenship', 'Druhý nájomca: štátna príslušnosť', 'Druhý nájomca', { voice: true, suggest: CITIZEN }),
      t('tenant2_doc', 'Druhý nájomca: druh a číslo dokladu totožnosti', 'Druhý nájomca', { sensitive: true, hint: 'Len do Wordu, Rozia ho neukladá.' }),
      t('tenant2_address', 'Druhý nájomca: trvalý pobyt', 'Druhý nájomca', { voice: true }),
      t('tenant2_email', 'Druhý nájomca: e-mail', 'Druhý nájomca', { voice: true }),
      t('tenant2_phone', 'Druhý nájomca: telefón', 'Druhý nájomca', { voice: true }),
      ...COMPANY('tenant2', 'Druhý nájomca'),
    ];
    case 'plnomocenstvo-energie': return [
      ...SIGN(),
      d('transfer_date', 'Dátum kúpnej zmluvy (prevodu)', 'Plnomocenstvo', { voice: true }),
      t('manager_name', 'Správca bytového domu', 'Dodávatelia a správca', { voice: true }),
      t('supplier_water', 'Dodávateľ vody', 'Dodávatelia a správca', { voice: true, suggest: SUPPLIERS.water }),
      t('supplier_electricity', 'Dodávateľ elektriny', 'Dodávatelia a správca', { voice: true, suggest: SUPPLIERS.electricity }),
      t('supplier_gas', 'Dodávateľ plynu', 'Dodávatelia a správca', { voice: true, suggest: SUPPLIERS.gas }),
      t('supplier_waste', 'Odvoz odpadu', 'Dodávatelia a správca', { voice: true, suggest: SUPPLIERS.waste }),
      t('supplier_tv', 'Káblová televízia', 'Dodávatelia a správca', { voice: true }),
      t('supplier_phone', 'Telefón / internet', 'Dodávatelia a správca', { voice: true }),
      ...agentFields(),
      ...sellerFields(sc, sn, true, 'Splnomocniteľ'),
    ];
    case 'plnomocenstvo-prevod': return [
      ...SIGN(),
      d('validity_date', 'Plnomocenstvo platí najneskôr do', 'Plnomocenstvo', { voice: true }),
      ...agentFields(),
      ...sellerFields(sc, sn, true, 'Splnomocniteľ'),
    ];
    case 'obhliadka': return [
      d('view_date', 'Dátum obhliadky', 'Obhliadka', { voice: true }),
      { key: 'view_time', label: 'Čas obhliadky', kind: 'time', group: 'Obhliadka', voice: true, placeholder: '14:30' },
      c('interest', 'Záujem o', 'Obhliadka', [{ v: 'kupa', l: 'Kúpu' }, { v: 'najom', l: 'Nájom' }], { voice: true }),
      t('visitor_name', 'Meno a priezvisko záujemcu', 'Záujemca', { voice: true }),
      t('visitor_address', 'Bydlisko', 'Záujemca', { voice: true }),
      t('visitor_phone', 'Telefón', 'Záujemca', { voice: true }),
      t('visitor_email', 'E-mail', 'Záujemca', { voice: true }),
      ...SIGN(),
    ];
    case 'upi': return [
      ...SIGN(),
      t('office_address', 'Adresa úradu (mimo Bratislavy)', 'Úrad', { voice: true }),
    ];
  }
}

function agentFields(): FieldDef[] {
  return [
    t('agent_name', 'Meno a priezvisko', 'Splnomocnenec', { voice: true }),
    d('agent_birth', 'Dátum narodenia', 'Splnomocnenec', { voice: true }),
    t('agent_rc', 'Rodné číslo', 'Splnomocnenec', { sensitive: true, hint: 'Len do Wordu, Rozia ho neukladá.' }),
    t('agent_citizenship', 'Štátna príslušnosť', 'Splnomocnenec', { voice: true, suggest: CITIZEN }),
    t('agent_address', 'Trvalý pobyt', 'Splnomocnenec', { voice: true }),
    t('agent_doc', 'Druh a číslo dokladu totožnosti', 'Splnomocnenec', { sensitive: true, hint: 'Len do Wordu, Rozia ho neukladá.' }),
  ];
}

/** Prečo je pole „citlivé“ aj pre doklady: všetko, čo je `sensitive`, sa nikdy neextrahuje z hlasu. */
export const voiceKeys = (doc: DocKey, o: Parameters<typeof fieldsFor>[1] = {}): string[] => fieldsFor(doc, o).filter((f) => f.voice && !f.sensitive).map((f) => f.key);

/* ───────── Zber hodnôt s pôvodom ───────── */

export interface FieldCtx {
  doc: DocKey;
  todayIso: string;
  askingPrice: number | null;
  salePrice: number | null;
  areaMandate: number | null;
  areaWorksheet: number | null;
  /** Poschodie bytu z LV a z pracovného listu (rozpor sa nerieši potichu). */
  floorLv?: string | null;
  floorWorksheet?: string | null;
  lv: StoredLv | null;
  /** Termín podpisu kúpnej zmluvy z obchodu (ISO), ak je zadaný. */
  contractDue: string | null;
  brokerCity: string | null;
  sellerCount: number;
  sellerNames: string[];
  kind?: string | null;
  transaction?: string | null;
  /** Provízia v % z náboru (zmluva o sprostredkovaní). */
  commissionPct?: number | null;
  /** Pracovný list a karta náboru: zdroje popisu nehnuteľnosti. */
  ws?: PropWs | null;
  mandateLvNo?: string | null;
  mandateParcel?: string | null;
  /** Opis bytu z pracovného listu: „3 izby, balkón (5 m²), pivnica“. */
  flatDesc?: string | null;
  /** Klient náboru je firma alebo SZČO: obchodné meno, IČO a sídlo z karty klienta. */
  sellerCompany?: { name: string; ico: string | null; seat: string | null } | null;
}

const num = (v: number | null) => (v == null || !Number.isFinite(v) ? null : String(Math.round(v * 100) / 100).replace('.', ','));
export const same = (a: string, b: string) => a.replace(/[\s ]/g, '').replace(',', '.').toLowerCase() === b.replace(/[\s ]/g, '').replace(',', '.').toLowerCase();

/** Pridá kandidáta; rovnaká hodnota z iného zdroja nevytvára konflikt (zdroje sa zlúčia do prvého). */
export function addCand(list: Cand[], value: string | null | undefined, source: Source): void {
  const v = (value ?? '').trim();
  if (!v || list.some((x) => same(x.value, v))) return;
  list.push({ value: v, source });
}

/** Kandidáti na hodnoty polí z toho, čo Rozia už vie (bez hlasu a ručných údajov). */
export function collectCands(ctx: FieldCtx): Record<string, Cand[]> {
  const out: Record<string, Cand[]> = {};
  const put = (k: string, v: string | null | undefined, s: Source) => { (out[k] ??= []); addCand(out[k]!, v, s); };
  const lv = ctx.lv;
  const muni = lv?.municipality ? locativeSk(titleCase(lv.municipality)) : null;
  if (ctx.sellerCompany) {
    put('seller1_company', ctx.sellerCompany.name, 'klient');
    put('seller1_ico', ctx.sellerCompany.ico, 'klient');
    put('seller1_seat', ctx.sellerCompany.seat, 'klient');
  }
  if ((ctx.doc === 'plnomocenstvo-energie' || ctx.doc === 'plnomocenstvo-prevod') && ctx.contractDue && skDate(ctx.contractDue)) put('transfer_date', ctx.contractDue, 'obchod');
  const place = muni ?? (ctx.brokerCity ? locativeSk(ctx.brokerCity) : null);
  put('sign_place', place, muni ? 'lv' : 'kancelaria');
  const due = ctx.doc === 'kupna' && ctx.contractDue && skDate(ctx.contractDue) ? ctx.contractDue : null;
  put('sign_date', due ?? ctx.todayIso, due ? 'obchod' : 'predvolene');
  if (ctx.doc === 'obhliadka') put('view_date', ctx.todayIso, 'predvolene');
  if (ctx.doc === 'kupna' || ctx.doc === 'najom') {
    put(ctx.doc === 'najom' ? 'rent' : 'price', num(ctx.askingPrice), 'nabor');
    if (ctx.doc === 'kupna') put('price', num(ctx.salePrice), 'obchod');
    put('area', num(ctx.areaMandate), 'nabor');
    put('area', num(ctx.areaWorksheet), 'pracovny-list');
    put('floor', ctx.floorLv, 'lv');
    put('floor', ctx.floorWorksheet, 'pracovny-list');
    // Ťarchy z časti C LV: uložené len pri novších LV (migrácia 0083). Prázdny zoznam = „nič sme nenašli“, nie istota.
    const enc = lv?.encumbrances;
    if (enc) put('encumbrances', enc.length ? enc.join('; ') : 'žiadne', 'lv');
  }
  if (ctx.doc === 'zmluva') {
    put('price', num(ctx.askingPrice), 'nabor');
    put('commission_pct', num(ctx.commissionPct ?? null), 'nabor');
    put('floor', ctx.floorLv, 'lv');
    put('floor', ctx.floorWorksheet, 'pracovny-list');
    put('kind', 'exkluzivna', 'predvolene');
    put('place', 'mimo-priestorov', 'predvolene');
  }
  if (ctx.doc === 'kupna' && (ctx.kind === 'byt' || ctx.kind === 'dom')) put('flat_desc', ctx.flatDesc, 'pracovny-list');
  if (ctx.doc === 'rezervacia') {
    put('area', num(ctx.areaMandate), 'nabor');
    put('area', num(ctx.areaWorksheet), 'pracovny-list');
    put('floor', ctx.floorLv, 'lv');
    put('floor', ctx.floorWorksheet, 'pracovny-list');
    put('price', num(ctx.askingPrice), 'nabor');
    put('price', num(ctx.salePrice), 'obchod');
    put('model', 'express', 'predvolene');
    put('flat_desc', ctx.flatDesc, 'pracovny-list');
    const enc = lv?.encumbrances;
    if (enc) put('encumbrances', enc.length ? enc.join('; ') : 'žiadne', 'lv');
  }
  if (ctx.doc !== 'obhliadka') {
    for (const [k, list] of Object.entries(propertyCands(ctx.kind, lv, ctx.ws, { lvNo: ctx.mandateLvNo ?? null, parcelNo: ctx.mandateParcel ?? null, areaM2: ctx.areaMandate }))) {
      for (const c of list) put(k, c.value, c.source);
    }
  }
  if (ctx.doc === 'kupna') { put('payment', 'uschova', 'predvolene'); put('copies', '4', 'predvolene'); }
  if (ctx.doc === 'najom') put('copies', '2', 'predvolene');
  if (ctx.doc === 'kupna') put('fee', 'kupujuci', 'predvolene');
  if (ctx.doc === 'najom') put('smoking', 'zakazane', 'predvolene');
  return out;
}

export function buildRows(ctx: FieldCtx): Row[] {
  const cands = collectCands(ctx);
  return fieldsFor(ctx.doc, { sellerCount: ctx.sellerCount, sellerNames: ctx.sellerNames, kind: ctx.kind, transaction: ctx.transaction })
    .map((def) => ({ def, cands: def.sensitive ? [] : (cands[def.key] ?? []) }));
}

/** Pri viacerých rôznych hodnotách je to konflikt: pole ostane prázdne, kým maklér nevyberie. */
export const isConflict = (r: Row): boolean => r.cands.length > 1;

/** Predvolená hodnota riadku: jediný kandidát, inak nič (konflikt rieši maklér). */
export const defaultValue = (r: Row): string => (r.cands.length === 1 ? r.cands[0]!.value : '');

/* ───────── Hlas: čo smie model vyplniť ───────── */

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const cl = (v: unknown, max: number) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/**
 * Odpoveď modelu → bezpečný návrh: len polia, ktoré smú z hlasu (`voice`, nie `sensitive`), hodnoty podľa druhu poľa.
 * Rodné čísla, čísla dokladov a dlhé rady číslic sa zahodia vždy, aj keby ich model vrátil. Dátumy musia byť ISO, ostatné sa zahodia.
 */
export function sanitizeVoiceFields(doc: DocKey, raw: unknown, o: Parameters<typeof fieldsFor>[1] = {}): Record<string, string> {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const out: Record<string, string> = {};
  for (const f of fieldsFor(doc, o)) {
    if (!f.voice || f.sensitive || !(f.key in src)) continue;
    const s = cl(src[f.key], f.kind === 'text' ? (f.max ?? 200) : 40);
    if (!s || /\d{6}\s*\/\s*\d{3,4}/.test(s) || /\d(?:[\s.-]?\d){8,}/.test(s)) continue;
    switch (f.kind) {
      case 'date': if (ISO.test(s) && skDate(s)) out[f.key] = s; break;
      case 'time': { const mm = s.match(/^(\d{1,2})[:.](\d{2})$/); if (mm && Number(mm[1]) < 24 && Number(mm[2]) < 60) out[f.key] = `${Number(mm[1])}:${mm[2]}`; break; }
      case 'money': case 'number': { const x = s.replace(/[\s ]/g, '').replace(',', '.'); if (/^\d+(\.\d{1,2})?$/.test(x) && Number(x) > 0 && Number(x) < 1e9) out[f.key] = x.replace('.', ','); break; }
      case 'int': { const x = s.replace(/\s/g, ''); if (/^\d{1,3}$/.test(x) && Number(x) > 0) out[f.key] = x; break; }
      case 'choice': { const opt = f.options!.find((p) => p.v === s); if (opt) out[f.key] = opt.v; break; }
      default: out[f.key] = s;
    }
  }
  return out;
}

/* ───────── Odoslaný formulár → vstup generátorov ───────── */

export const FIELD_PREFIX = 'f_';

/** Zo vstupu formulára (kľúče `f_<pole>`) vyberie len známe polia, vyčistí ich a skryté (neplatné pri zvolenej úhrade) zahodí. */
export function readFormFields(doc: DocKey, get: (name: string) => string | null, o: Parameters<typeof fieldsFor>[1] = {}): Record<string, string> {
  const defs: FieldDef[] = [...fieldsFor(doc, o), ...ALL_PROPERTY_DEFS.filter((p) => !fieldsFor(doc, o).some((d) => d.key === p.key))];
  const raw: Record<string, string> = {};
  for (const f of defs) raw[f.key] = cl(get(`${FIELD_PREFIX}${f.key}`), f.kind === 'text' ? (f.max ?? 200) : 60);
  const out: Record<string, string> = {};
  for (const f of defs) {
    if (f.when && !f.when.in.includes(raw[f.when.key] ?? '')) continue;
    let s = raw[f.key]!;
    if (!s) continue;
    switch (f.kind) {
      case 'date': { const sk = skDate(s); if (!sk) continue; s = sk; break; }
      case 'time': { const mm = s.match(/^(\d{1,2})[:.](\d{2})$/); if (!mm || Number(mm[1]) > 23 || Number(mm[2]) > 59) continue; s = `${Number(mm[1])}:${mm[2]}`; break; }
      case 'money': case 'number': { const x = s.replace(/[\s ]/g, '').replace(',', '.'); if (!/^\d+(\.\d+)?$/.test(x) || Number(x) <= 0 || Number(x) >= 1e9) continue; s = x; break; }
      case 'int': { if (!/^\d{1,3}$/.test(s) || Number(s) <= 0) continue; break; }
      case 'choice': if (!f.options!.some((p) => p.v === s)) continue; break;
      default: break;
    }
    out[f.key] = s;
  }
  return out;
}

/** Číslo z poľa (EUR, výmera) alebo null. */
export const numField = (v: string | undefined): number | null => {
  const x = Number((v ?? '').replace(/[\s ]/g, '').replace(',', '.'));
  return Number.isFinite(x) && x > 0 ? x : null;
};

export interface ClientHit { name: string; address: string; phone: string; email: string; birth: string; company?: boolean; ico?: string }
/**
 * Výber klienta do strany (kupujúci, nájomca, záujemca): najprv sa zmažú VŠETKY polia tejto strany (aj rodné číslo, doklad, rodinný stav,
 * kontakt), aby po zmene klienta neostali údaje predošlej osoby, potom sa vložia len údaje nového klienta.
 */
export function applyClientToParty(
  prefix: string, c: ClientHit, keys: string[],
  state: { val: Record<string, string>; src: Record<string, Source | null>; cands: Record<string, Cand[]> },
): { val: Record<string, string>; src: Record<string, Source | null>; cands: Record<string, Cand[]>; n: number } {
  const val = { ...state.val }, src = { ...state.src }, cands = { ...state.cands };
  for (const k of keys) if (k.startsWith(`${prefix}_`)) { val[k] = ''; src[k] = null; delete cands[k]; }
  let n = 0;
  // Firma alebo SZČO: obchodné meno, IČO a sídlo idú do skupiny „firma“, údaje o osobe sa nevyplnia.
  if (c.company && keys.includes(`${prefix}_company`)) {
    const cm: Record<string, string> = { company: c.name, ico: c.ico ?? '', seat: c.address, phone: c.phone, email: c.email };
    for (const [part, v] of Object.entries(cm)) {
      const k = `${prefix}_${part}`;
      if (!v || !keys.includes(k)) continue;
      val[k] = v; src[k] = 'klient'; cands[k] = [{ value: v, source: 'klient' }]; n += 1;
    }
    return { val, src, cands, n };
  }
  const map: Record<string, string> = { name: c.name, address: c.address, phone: c.phone, email: c.email, birth: c.birth };
  for (const [part, v] of Object.entries(map)) {
    const k = `${prefix}_${part}`;
    if (!v || !keys.includes(k)) continue;
    val[k] = v; src[k] = 'klient'; cands[k] = [{ value: v, source: 'klient' }]; n += 1;
  }
  return { val, src, cands, n };
}

/** Údaje z fotky občianskeho preukazu do strany (kupujúci, nájomca…): prepíšu len meno, adresu a dátum narodenia, ostatné polia ostanú. */
export function applyIdToParty(
  prefix: string, id: { full_name?: string; address?: string; birth_date?: string }, keys: string[],
  state: { val: Record<string, string>; src: Record<string, Source | null>; cands: Record<string, Cand[]> },
): { val: Record<string, string>; src: Record<string, Source | null>; cands: Record<string, Cand[]>; n: number } {
  const val = { ...state.val }, src = { ...state.src }, cands = { ...state.cands };
  let n = 0;
  for (const [part, v] of Object.entries({ name: id.full_name, address: id.address, birth: id.birth_date })) {
    const k = `${prefix}_${part}`;
    if (!v || !keys.includes(k)) continue;
    val[k] = v; src[k] = 'doklad'; cands[k] = [{ value: v, source: 'doklad' }]; n += 1;
  }
  return { val, src, cands, n };
}

/** Kľúče, ktoré sa medzi dokumentmi náboru neprenášajú (patria len jednému dokumentu alebo majú vlastný predvolený zdroj). */
const NO_CARRY = new Set(['model', 'payment', 'fee', 'filing_by', 'copies', 'sign_date', 'sign_place', 'view_date', 'start', 'end', 'rent', 'services', 'commission_pct', 'kind', 'variant']);
export const isCarryKey = (k: string): boolean => !NO_CARRY.has(k) && !k.startsWith('meter_');

/**
 * Čo z už zadaného v inom dokumente sa ponúkne v tomto: prázdne pole sa vyplní (zdroj „z predošlého dokumentu“). Ak pole už má hodnotu
 * z iného zdroja (LV, klient, nábor) a nová sa líši, vznikne konflikt a vyberá maklér; sumy (EUR) sa pri rozpore nemenia ani nerozhodujú.
 * Hodnoty žijú len v pamäti stránky (nikam sa neukladajú), po obnovení stránky zmiznú.
 */
export function carryInto(
  store: Record<string, string>, defs: Pick<FieldDef, 'key' | 'kind'>[],
  state: { val: Record<string, string>; src: Record<string, Source | null>; cands: Record<string, Cand[]> },
): { val: Record<string, string>; src: Record<string, Source | null>; cands: Record<string, Cand[]>; n: number } | null {
  let n = 0;
  const val = { ...state.val }, src = { ...state.src }, cands = { ...state.cands };
  for (const { key: k, kind } of defs) {
    const v = store[k];
    if (!v || !isCarryKey(k)) continue;
    const cur = (val[k] ?? '').trim();
    const have = cands[k] ?? [];
    if (!cur && have.length === 0) { val[k] = v; src[k] = 'predosly'; n += 1; continue; }
    if (kind === 'money' || src[k] === 'rucne' || src[k] === 'predosly' || src[k] === 'hlas' || src[k] === 'doklad') continue;
    const known = cur ? [...(have.length ? have : [{ value: cur, source: src[k] ?? 'rucne' } as Cand])] : have;
    if (known.some((c) => same(c.value, v))) continue;
    cands[k] = [...known, { value: v, source: 'predosly' }];
    val[k] = ''; src[k] = null; n += 1;
  }
  return n ? { val, src, cands, n } : null;
}

const NEVER_STORE = /(^|_)(rc|doc|iban|rodne|id_no|op)(_|$)/;
const LOOKS_BIRTH_NO = /\d{6}\s*\/\s*\d{3,4}|(^|\D)\d{9,10}(\D|$)/;
const LOOKS_IBAN = /[A-Z]{2}\d{2}\s?[A-Z0-9]{4}[A-Z0-9 ]{8,}/i;

/**
 * Hodnoty formulára, ktoré sa smú uložiť k náboru (migrácia 0084) a ponúknuť v ďalších dokumentoch: surové hodnoty z formulára
 * (dátumy ISO), bez citlivých polí (rodné číslo, doklad, IBAN, čísla meračov) a bez hodnôt, ktoré tak vyzerajú. Prázdne polia sa neposielajú.
 */
export function storableFields(doc: DocKey, get: (name: string) => string | null, o: Parameters<typeof fieldsFor>[1] = {}): Record<string, string> {
  const defs: FieldDef[] = [...fieldsFor(doc, o), ...ALL_PROPERTY_DEFS.filter((p) => !fieldsFor(doc, o).some((d) => d.key === p.key))];
  const out: Record<string, string> = {};
  for (const f of defs) {
    if (f.sensitive || !isCarryKey(f.key) || NEVER_STORE.test(f.key) || !/^[a-z][a-z0-9_]{0,48}$/.test(f.key)) continue;
    const v = cl(get(`${FIELD_PREFIX}${f.key}`), f.kind === 'text' ? Math.min(f.max ?? 200, 400) : 60);
    if (!v) continue;
    if ((!/(phone|tel)/.test(f.key) && LOOKS_BIRTH_NO.test(v)) || LOOKS_IBAN.test(v)) continue;
    out[f.key] = v;
  }
  return out;
}
