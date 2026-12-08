/**
 * Kontrola dokladov k náboru (migrácia 0024). Stav dokladov je v databáze (mandate_documents), pravidlá, ktoré doklady sa vyžadujú,
 * sú tie isté ako pri návrhu dokumentov (document_rules, fáza „nabor“). Tu sú popisy, stav a súhrn pre prehľad.
 */
export type DocStatus = 'prijaty' | 'skontrolovany' | 'nepotrebny';

export const DOC_STATUS_LABEL: Record<DocStatus | 'chyba', string> = {
  chyba: 'Chýba',
  prijaty: 'Prijatý',
  skontrolovany: 'Skontrolovaný',
  nepotrebny: 'Nepotrebný',
};

/** Čitateľné názvy dokladov podľa kódu pravidla; ak kód chýba, použije sa názov šablóny z knižnice alebo upravený kód. */
export const DOC_LABEL: Record<string, string> = {
  'aml-dotaznik-makler': 'AML dotazník',
  'zaznam-o-obhliadke': 'Záznam o vykonanej obhliadke',
  'pnz-poziadavka-na-zmluvu': 'Požiadavka na zmluvu (PNZ)',
  'zmluva-o-sprostredkovani-predaja': 'Zmluva o sprostredkovaní predaja',
  'zmluva-o-sprostredkovani-prenajmu': 'Zmluva o sprostredkovaní prenájmu',
  'pracovny-list-byt': 'Pracovný list bytu',
  'pracovny-list-dom': 'Pracovný list domu',
  'pracovny-list-pozemok': 'Pracovný list pozemku',
  'pracovny-list-stavba': 'Pracovný list stavby',
  'pracovny-list-komercny-priestor': 'Pracovný list komerčného priestoru',
  'plnomocenstvo-prehlasenie-energii-byt': 'Plnomocenstvo na prepis energií (byt)',
  'plnomocenstvo-prehlasenie-energii-dom': 'Plnomocenstvo na prepis energií (dom)',
  'plnomocenstvo-prevod-domu': 'Plnomocenstvo na prevod domu',
  'prepis-elektriny': 'Prepis elektriny',
  'prepis-plynu': 'Prepis plynu',
  'prepis-vody': 'Prepis vody',
  'informacny-list-zaujemca': 'Informačný list pre záujemcu',
  'n-plus-checklist': 'Checklist Nájom plus',
  'cennik-doplnkovych-sluzieb': 'Cenník doplnkových služieb',
};

/** „prepis-vody-xy“ → „Prepis vody xy“ (len záložný popis pre neznámy kód). */
const humanize = (code: string): string => {
  const t = code.replace(/[-_]+/g, ' ').trim();
  return t ? t[0]!.toUpperCase() + t.slice(1) : code;
};

export const docLabel = (code: string, title?: string | null): string => DOC_LABEL[code] ?? (title && title.trim()) ?? humanize(code);

export interface DocState {
  template_code: string;
  requirement: 'povinna' | 'odporucana';
  sort_pos: number;
  title: string | null;
  status: DocStatus | null;
  note: string | null;
  set_at: string | null;
  checked_at: string | null;
}

export interface DocSummary { required: number; done: number; checked: number; missing: number; complete: boolean }

/** Súhrn povinných dokladov jedného náboru (odporúčané sa nepočítajú). */
export function summarize(states: readonly Pick<DocState, 'requirement' | 'status'>[]): DocSummary {
  const must = states.filter((s) => s.requirement === 'povinna');
  const done = must.filter((s) => s.status != null).length;
  const checked = must.filter((s) => s.status === 'skontrolovany').length;
  return { required: must.length, done, checked, missing: must.length - done, complete: must.length > 0 ? done === must.length : true };
}

export interface OverviewRow {
  mandate_id: string; title: string; broker_id: string; property_type: string; transaction: string;
  deal_step: number; created_at: string; required: number; done: number; checked: number; missing: string[];
}

/** Najprv nábory s najviac chýbajúcimi povinnými dokladmi, potom podľa veku (staršie hore). */
export function sortOverview<T extends Pick<OverviewRow, 'required' | 'done' | 'created_at'>>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => (b.required - b.done) - (a.required - a.done) || Date.parse(a.created_at) - Date.parse(b.created_at));
}

/** Stavy, ktoré smie nastaviť maklér cez formulár (kontrolu robí admin zvlášť). */
export const SETTABLE: readonly (DocStatus | 'chyba')[] = ['prijaty', 'nepotrebny', 'chyba'];
export const isSettable = (v: string): v is 'prijaty' | 'nepotrebny' | 'chyba' => (SETTABLE as readonly string[]).includes(v);
