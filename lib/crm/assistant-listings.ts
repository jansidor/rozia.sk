import { adPrice, adValues, AD_STATUS_LABEL, CONDITIONS, isAdStatus, parseAdForm, type Ad, type AdData, type AdStatus, type AdValues } from './ads';
import { cleanSearch } from './listing';

/**
 * AI pomocník a inzeráty: vie nájsť inzerát podľa názvu a navrhnúť jeho zmenu (cena, stav, údaje).
 * Model nič nezapisuje. Zmenu len navrhne, používateľ ju potvrdí tlačidlom a až vtedy sa zapíše cez databázové funkcie
 * save_listing a set_listing_status (tie vynucujú, že inzerát smie meniť len jeho maklér alebo admin). Čisté funkcie.
 */

export const canEditListings = (role: string): boolean => role === 'broker' || role === 'admin';

const FIELD_LABEL: Record<string, string> = {
  status: 'Stav', title: 'Názov', description: 'Popis', transaction: 'Typ obchodu', property_type: 'Typ nehnuteľnosti', locality: 'Obec', street: 'Ulica',
  price: 'Cena', price_on_request: 'Cena dohodou', area_m2: 'Úžitková plocha (m²)', land_area_m2: 'Plocha pozemku (m²)', rooms: 'Izby', floor: 'Poschodie',
  condition: 'Stav nehnuteľnosti', energy_class: 'Energetická trieda',
};

/** Polia, ktoré smie model navrhnúť zmeniť (hodnoty sú text, kontroluje ich parseAdForm). */
export const CHANGE_KEYS = ['status', 'title', 'description', 'transaction', 'property_type', 'locality', 'street', 'price', 'price_on_request', 'area_m2', 'land_area_m2', 'rooms', 'floor', 'condition', 'energy_class'] as const;
export type Change = Partial<Record<(typeof CHANGE_KEYS)[number], string>>;

export const LISTING_TOOLS = [
  {
    name: 'find_listings',
    description: 'Nájde inzeráty podľa názvu, obce alebo ulice (najviac 6). Vráti id, názov, stav, cenu a či ich používateľ môže meniť. Použi pred každou zmenou.',
    input_schema: { type: 'object', properties: { query: { type: 'string', description: 'Časť názvu, obce alebo ulice, napr. „Trnava 3-izbový“.' } }, required: ['query'] },
  },
  {
    name: 'propose_listing_change',
    description: 'Navrhne zmenu jedného inzerátu. Nič nezapíše: používateľ zmenu uvidí a musí ju potvrdiť tlačidlom. Volaj len pre inzerát z find_listings, ktorý používateľ môže meniť.',
    input_schema: {
      type: 'object',
      properties: {
        listing_id: { type: 'string', description: 'id z find_listings' },
        status: { type: 'string', enum: ['rozpracovany', 'aktivny', 'rezervovany', 'predany', 'stiahnuty'], description: 'Nový stav: aktívny, rezervovaný, predaný, stiahnutý alebo rozpracovaný.' },
        price: { type: 'string', description: 'Nová cena v eurách ako číslo, napr. 129000.' },
        price_on_request: { type: 'string', enum: ['1', ''], description: '„1“ = cena dohodou, prázdne = cena podľa poľa price.' },
        title: { type: 'string' }, description: { type: 'string' }, locality: { type: 'string' }, street: { type: 'string' },
        area_m2: { type: 'string' }, land_area_m2: { type: 'string' }, rooms: { type: 'string' }, floor: { type: 'string' },
        transaction: { type: 'string', enum: ['predaj', 'prenajom'] },
        condition: { type: 'string', enum: CONDITIONS.map((c) => c.value) },
        energy_class: { type: 'string', enum: ['A0', 'A1', 'A', 'B', 'C', 'D', 'E', 'F', 'G', ''] },
      },
      required: ['listing_id'],
    },
  },
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

/** Z neznámeho vstupu nechá len povolené polia ako text. Prázdny výsledok je null. */
export function sanitizeChange(raw: unknown): Change | null {
  if (!raw || typeof raw !== 'object') return null;
  const out: Change = {};
  for (const k of CHANGE_KEYS) {
    const v = (raw as Record<string, unknown>)[k];
    if (typeof v !== 'string' && typeof v !== 'number') continue;
    out[k] = String(v).replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').trim().slice(0, k === 'description' ? 10_000 : 300);
  }
  return Object.keys(out).length > 0 ? out : null;
}

export type { Proposal, ProposalLine } from './assistant-actions';
import type { ProposalLine } from './assistant-actions';

/** Nábor prepojený s inzerátom (len to, čo treba na rozhodnutie o cene). */
export type MandateRef = { asking_price: number | null; status: string; anonymized_at: string | null } | null;

const eurN = (v: number | null | undefined): string => (v == null ? '–' : `${Number(v).toLocaleString('sk-SK')} €`);

/**
 * Kde sa zmena inzerátu prejaví a kto ju uvidí. Cena sa v databáze (0086) mení naraz v inzeráte aj v aktívnom nábore;
 * uzavretý nábor sa neprepisuje a neprepojený inzerát mení len seba. Vracia aj riadok „Cena v nábore“ pre kartu návrhu.
 */
export function listingScope(ad: Pick<Ad, 'mandate_id' | 'price'>, finalStatus: AdStatus, data: AdData | null, mandate: MandateRef): { hint: string; lines: ProposalLine[] } {
  const lines: ProposalLine[] = [];
  const priceChanged = data != null && data.price !== ad.price;
  let text = 'Zmena sa prejaví v inzeráte v Rozii, nie na webe realitynb.sk.';
  if (priceChanged) {
    if (data.price == null || data.price_on_request) text += ' Cena dohodou sa uloží len v inzeráte, cena náboru ostáva.';
    else if (!ad.mandate_id) text += ' Inzerát nie je prepojený s náborom, cena sa zmení len v inzeráte (admin ho môže prepojiť na karte inzerátu).';
    else if (!mandate || mandate.status !== 'aktivny' || mandate.anonymized_at) text += ' Nábor je uzavretý alebo archivovaný, jeho cenu nemením, zmení sa len inzerát.';
    else if (mandate.asking_price === data.price) text += ' Cena náboru je už rovnaká.';
    else {
      lines.push({ label: 'Cena v nábore', from: eurN(mandate.asking_price), to: eurN(data.price) });
      text += ' Cena sa zmení naraz v inzeráte aj v nábore (Nehnuteľnosti), obe, alebo žiadna.';
    }
  }
  if (finalStatus === 'rozpracovany') text += ' Inzerát je rozpracovaný, vidí ho len jeho maklér a admin.';
  return { hint: text, lines };
}

export type Built = { error: string } | { status: AdStatus | null; data: AdData | null; lines: ProposalLine[] };

const eur = (v: string): string => (v === '' ? '–' : `${Number(v.replace(/\s/g, '').replace(',', '.')).toLocaleString('sk-SK')} €`);

/** Spojí zmenu s aktuálnym inzerátom, skontroluje ju rovnako ako formulár a vráti, čo sa naozaj zmení. */
export function buildChange(ad: Ad, input: Change): Built {
  const change: Change = { ...input };
  const cur = adValues(ad);
  const next: AdValues = { ...cur };
  const lines: ProposalLine[] = [];
  let status: AdStatus | null = null;
  if (change.status !== undefined && change.status !== '') {
    if (!isAdStatus(change.status)) return { error: 'Neplatný stav inzerátu.' };
    if (change.status !== ad.status) { status = change.status; lines.push({ label: FIELD_LABEL.status!, from: AD_STATUS_LABEL[ad.status], to: AD_STATUS_LABEL[change.status] }); }
  }
  // Nová cena zruší „cena dohodou“, ak to používateľ nežiada výslovne.
  if (change.price !== undefined && change.price !== '' && change.price_on_request === undefined) change.price_on_request = '';
  for (const k of CHANGE_KEYS) {
    if (k === 'status') continue;
    const v = change[k];
    if (v !== undefined) next[k] = v;
  }
  const parsed = parseAdForm(next);
  if ('error' in parsed) return { error: parsed.error };
  const after = adValues({ ...ad, ...parsed.data });
  let dataChanged = false;
  for (const k of CHANGE_KEYS) {
    if (k === 'status' || after[k] === cur[k]) continue;
    dataChanged = true;
    const show = (v: string) => (k === 'description' && v.length > 80 ? `${v.slice(0, 80)}…` : k === 'price_on_request' ? (v ? 'áno' : 'nie') : k === 'price' ? eur(v) : v || '–');
    lines.push({ label: FIELD_LABEL[k] ?? k, from: show(cur[k]), to: show(after[k]) });
  }
  if (lines.length === 0) return { error: 'Inzerát už má tieto hodnoty, nič sa nemení.' };
  return { status, data: dataChanged ? parsed.data : null, lines };
}

/** Hľadanie pre PostgREST: každé slovo musí byť v názve, obci alebo ulici (skupiny sa spájajú AND). */
export function searchFilters(query: unknown): string[] {
  const words = cleanSearch(typeof query === 'string' ? query : '').split(' ').filter((w) => w.length >= 2).slice(0, 4);
  return words.map((w) => `title.ilike.%${w}%,locality.ilike.%${w}%,street.ilike.%${w}%`);
}

export const adSummary = (a: Ad, canEdit: boolean) => ({
  id: a.id, nazov: a.title, obec: a.locality, ulica: a.street, stav: AD_STATUS_LABEL[a.status], cena: adPrice(a), mozno_upravit: canEdit,
});
