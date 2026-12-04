/**
 * 7 krokov obchodu od náboru po uzavretie (detail náboru). Aktuálny krok a odškrtnuté doklady sú v databáze
 * (mandates.deal_step, deal_checks, migrácia 0014); popis krokov a zoznam dokladov je tu.
 * Kľúč položky (`key`) sa ukladá do databázy: nemeniť, len pridávať. Formát ^[a-z0-9_]{1,40}$ stráži aj databáza.
 */
export type DealPhase = 'predaj' | 'zmluvy' | 'odovzdanie';

export const PHASES: { key: DealPhase; label: string }[] = [
  { key: 'predaj', label: 'Predaj' },
  { key: 'zmluvy', label: 'Zmluvy a financovanie' },
  { key: 'odovzdanie', label: 'Odovzdanie a uzavretie' },
];

export interface DealCheck { key: string; label: string }
export interface DealStep {
  n: number;
  phase: DealPhase;
  title: string;
  short: string;
  what: string[];
  checks: DealCheck[];
  /** Šablóny, ktoré sa v kroku zídu (len odkaz do knižnice, nič sa negeneruje). */
  templatesHint?: string;
}

export const DEAL_STEPS: DealStep[] = [
  {
    n: 1, phase: 'predaj', title: 'Predaj – základné údaje', short: 'Základné údaje',
    what: [
      'Podpis zmluvy o sprostredkovaní a vyplnenie pracovného listu.',
      'Overenie LV: vlastníci, ťarchy, plomby.',
      'Fotky, inzerát, obhliadky a výber kupujúceho.',
    ],
    checks: [
      { key: 'zmluva_sprostredkovanie', label: 'Podpísaná zmluva o sprostredkovaní' },
      { key: 'lv_overeny', label: 'Aktuálny LV overený (ťarchy, plomby)' },
      { key: 'pracovny_list', label: 'Vyplnený pracovný list' },
      { key: 'kyc_predavajuci', label: 'AML / KYC všetkých predávajúcich' },
      { key: 'inzerat', label: 'Fotky a inzerát zverejnené' },
    ],
    templatesHint: 'Zmluvy o sprostredkovaní, AML dotazník, pracovný list',
  },
  {
    n: 2, phase: 'zmluvy', title: 'Vypracovanie a podpis RZ', short: 'Rezervačná zmluva',
    what: ['Kupujúci je vybraný, pripraví sa rezervačná zmluva (expres alebo trojdohoda) a podpíšu ju všetky strany.'],
    checks: [
      { key: 'kyc_kupujuci', label: 'AML / KYC všetkých kupujúcich' },
      { key: 'rz_podpisana', label: 'Rezervačná zmluva podpísaná všetkými stranami' },
    ],
    templatesHint: 'Rezervačné dohody (byt, dom, pozemok, stavba)',
  },
  {
    n: 3, phase: 'zmluvy', title: 'Úhrada rezervácie', short: 'Úhrada rezervácie',
    what: ['Kupujúci uhradí rezervačný poplatok. Rieši sa financovanie (hypotéka, úschova).'],
    checks: [
      { key: 'rezervacia_uhradena', label: 'Rezervačný poplatok pripísaný na účet' },
      { key: 'financovanie', label: 'Financovanie kupujúceho vyriešené (alebo hotovosť)' },
    ],
    templatesHint: 'Dodatok k rezervácii (predĺženie), dohoda o zániku rezervácie',
  },
  {
    n: 4, phase: 'zmluvy', title: 'Vypracovanie a podpis KZ', short: 'Kúpna zmluva',
    what: ['Kúpna zmluva podľa údajov z rezervačnej zmluvy, kontrola advokátom, podpis s úradne overenými podpismi.'],
    checks: [
      { key: 'kz_navrh', label: 'Návrh kúpnej zmluvy skontrolovaný' },
      { key: 'kz_podpisana', label: 'Kúpna zmluva podpísaná (overené podpisy)' },
      { key: 'uschova', label: 'Kúpna cena v úschove alebo zabezpečená bankou' },
    ],
    templatesHint: 'Požiadavka na zmluvu (PNZ)',
  },
  {
    n: 5, phase: 'zmluvy', title: 'Kataster – vklad', short: 'Kataster – vklad',
    what: ['Podanie návrhu na vklad vlastníckeho práva na okresnom úrade, katastrálnom odbore (napr. Ružomberok, Liptovský Mikuláš), sledovanie konania.'],
    checks: [
      { key: 'vklad_podany', label: 'Návrh na vklad podaný (číslo V)' },
      { key: 'poplatok_vklad', label: 'Správny poplatok za vklad uhradený' },
      { key: 'vklad_povoleny', label: 'Vklad povolený, nový LV overený' },
    ],
    templatesHint: 'Urgencia zápisu do katastra, žiadosť o späťvzatie návrhu',
  },
  {
    n: 6, phase: 'odovzdanie', title: 'Odovzdanie a prepis energií', short: 'Odovzdanie',
    what: ['Odovzdanie nehnuteľnosti s preberacím protokolom, stavy meračov a prepis elektriny, plynu a vody na nového vlastníka.'],
    checks: [
      { key: 'preberaci_protokol', label: 'Preberací protokol podpísaný (stavy meračov)' },
      { key: 'kluce', label: 'Kľúče odovzdané' },
      { key: 'prepis_energii', label: 'Prepis elektriny a plynu podaný' },
      { key: 'prepis_vody', label: 'Prepis vody podaný' },
    ],
    templatesHint: 'Preberací protokol, prepis SPP, SSE/SSD, vodárne, plnomocenstvá',
  },
  {
    n: 7, phase: 'odovzdanie', title: 'Obchod uzavretý', short: 'Uzavretý',
    what: ['Kúpna cena vyplatená predávajúcemu, provízia vyfakturovaná a uhradená, spis uzavretý.'],
    checks: [
      { key: 'kupna_cena_vyplatena', label: 'Kúpna cena vyplatená predávajúcemu' },
      { key: 'provizia_faktura', label: 'Faktúra za províziu vystavená' },
      { key: 'provizia_uhradena', label: 'Provízia uhradená' },
      { key: 'spis_uzavrety', label: 'Spis skontrolovaný a uzavretý' },
    ],
  },
];

export const STEP_COUNT = DEAL_STEPS.length;

export type StepState = 'vyplnene' | 'na_rade' | 'caka';
export const STEP_STATE_LABEL: Record<StepState, string> = { vyplnene: 'Vyplnené', na_rade: 'Na rade', caka: 'Čaká' };

export const clampStep = (n: unknown): number => {
  const v = Math.trunc(Number(n));
  return Number.isFinite(v) ? Math.min(STEP_COUNT, Math.max(1, v)) : 1;
};

export const stepState = (n: number, current: number): StepState => (n < current ? 'vyplnene' : n === current ? 'na_rade' : 'caka');

export const stepByKey = (key: string): DealStep | undefined => DEAL_STEPS.find((s) => s.checks.some((c) => c.key === key));

/** Koľko dokladov kroku je odškrtnutých. */
export function stepProgress(step: DealStep, done: ReadonlySet<string>): { done: number; total: number } {
  return { done: step.checks.filter((c) => done.has(c.key)).length, total: step.checks.length };
}

/** Všetky doklady celého postupu (pri potvrdení uzavretia ich overí aj databáza, close_deal v 0016). */
export const ALL_CHECK_KEYS: readonly string[] = DEAL_STEPS.flatMap((s) => s.checks.map((c) => c.key));

/** Chýbajúce doklady po krokoch (len kroky, kde niečo chýba). */
export function missingChecks(done: ReadonlySet<string>): { n: number; title: string; missing: string[] }[] {
  return DEAL_STEPS
    .map((s) => ({ n: s.n, title: s.title, missing: s.checks.filter((c) => !done.has(c.key)).map((c) => c.label) }))
    .filter((s) => s.missing.length > 0);
}

/** Stav kroku s ohľadom na uzavretý obchod: po uzavretí sú vyplnené všetky kroky. */
export const stepStateClosed = (n: number, current: number, closed: boolean): StepState => (closed ? 'vyplnene' : stepState(n, current));
