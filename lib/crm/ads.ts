import { PROPERTY_TYPES, TRANSACTIONS, isPropertyType, isTransaction, propertyTypeLabel, transactionLabel } from './mandate';
import { feedKey } from './nehnutelnosti';

/**
 * Inzeráty v CRM (migrácia 0042, tabuľky crm_listings*). Tu sú popisy, kontrola formulára a príprava inzerátu pre portály.
 * Tabuľka `listings` je niečo iné: patrí verejnému webu (lib/data.ts).
 */
export const AD_BUCKET = 'crm-listing-photos';
export const MAX_PHOTOS = 30;
/** Prehliadač fotku pred odoslaním zmenší (lib/crm/photo-resize.ts), server väčšie odmietne. */
export const MAX_PHOTO_BYTES = 3 * 1024 * 1024;
export const MAX_THUMB_BYTES = 300 * 1024;

export type AdStatus = 'rozpracovany' | 'aktivny' | 'rezervovany' | 'predany' | 'stiahnuty';
export const AD_STATUS_LABEL: Record<AdStatus, string> = {
  rozpracovany: 'Rozpracovaný', aktivny: 'Aktívny', rezervovany: 'Rezervovaný', predany: 'Predaný', stiahnuty: 'Stiahnutý',
};
export const isAdStatus = (v: unknown): v is AdStatus => typeof v === 'string' && Object.hasOwn(AD_STATUS_LABEL, v);

export type Portal = 'nehnutelnosti' | 'bazos';
export type PortalState = 'caka' | 'zverejneny' | 'chyba' | 'stiahnuty';
/**
 * Kým portál nie je napojený (portalConnected), potvrdené inzeráty čakajú a maklér ich môže vložiť ručne z balíka inzerátu.
 */
export const PORTALS: Record<Portal, { label: string; note: string }> = {
  nehnutelnosti: { label: 'Nehnutelnosti.sk', note: 'Cenu určuje zmluva kancelárie s portálom.' },
  bazos: { label: 'Bazoš', note: 'Automatický import stojí 8 centov za inzerát, ten beží 2 mesiace.' },
};
/** Nehnutelnosti.sk si ponuku sťahuje zo súboru, ktorý existuje až s kľúčom na serveri. Bazoš prístup zatiaľ nepridelil. */
export const portalConnected = (p: Portal): boolean => p === 'nehnutelnosti' && feedKey() !== null;
export const isPortal = (v: unknown): v is Portal => typeof v === 'string' && Object.hasOwn(PORTALS, v);
export const PORTAL_ACTIONS = ['potvrdit', 'zrusit', 'zapisat', 'stiahnut'] as const;
export const isPortalAction = (v: unknown): v is (typeof PORTAL_ACTIONS)[number] => (PORTAL_ACTIONS as readonly unknown[]).includes(v);

export const CONDITIONS = [
  { value: 'povodny', label: 'Pôvodný stav' },
  { value: 'ciastocna-rekonstrukcia', label: 'Čiastočná rekonštrukcia' },
  { value: 'rekonstrukcia', label: 'Kompletná rekonštrukcia' },
  { value: 'novostavba', label: 'Novostavba' },
] as const;
export const ENERGY_CLASSES = ['A0', 'A1', 'A', 'B', 'C', 'D', 'E', 'F', 'G'] as const;

export interface Ad {
  id: string; mandate_id: string | null; broker_id: string | null; source: 'rozia' | 'realitynb'; source_url: string | null; status: AdStatus;
  title: string; description: string | null; transaction: string; property_type: string | null; locality: string | null; street: string | null;
  price: number | null; price_on_request: boolean; area_m2: number | null; land_area_m2: number | null; rooms: number | null; floor: number | null;
  condition: string | null; energy_class: string | null; created_at: string; updated_at: string;
  web_status: AdStatus | null; web_price: number | null; web_price_on_request: boolean | null; web_changed_at: string | null;
}
export const AD_COLUMNS = 'id, mandate_id, broker_id, source, source_url, status, title, description, transaction, property_type, locality, street, price, price_on_request, area_m2, land_area_m2, rooms, floor, condition, energy_class, created_at, updated_at, web_status, web_price, web_price_on_request, web_changed_at';

/** Údaje inzerátu tak, ako ich berie save_listing a import_listing. */
export type AdData = Pick<Ad, 'title' | 'description' | 'transaction' | 'property_type' | 'locality' | 'street' | 'price' | 'price_on_request' | 'area_m2' | 'land_area_m2' | 'rooms' | 'floor' | 'condition' | 'energy_class'>;

export const AD_FIELDS = ['title', 'description', 'transaction', 'property_type', 'locality', 'street', 'price', 'price_on_request', 'area_m2', 'land_area_m2', 'rooms', 'floor', 'condition', 'energy_class'] as const;
export type AdValues = Record<(typeof AD_FIELDS)[number], string>;
export interface AdFormState { error: string | null; ok: string | null; values: AdValues | null; seq: number }
export const AD_FORM_INITIAL: AdFormState = { error: null, ok: null, values: null, seq: 0 };

const show = (n: number | null) => (n == null ? '' : String(n).replace('.', ','));
export const adValues = (a: Ad): AdValues => ({
  title: a.title, description: a.description ?? '', transaction: a.transaction, property_type: a.property_type ?? '', locality: a.locality ?? '',
  street: a.street ?? '', price: show(a.price), price_on_request: a.price_on_request ? '1' : '', area_m2: show(a.area_m2), land_area_m2: show(a.land_area_m2),
  rooms: show(a.rooms), floor: show(a.floor), condition: a.condition ?? '', energy_class: a.energy_class ?? '',
});
export const readAdForm = (get: (key: string) => string): AdValues => Object.fromEntries(AD_FIELDS.map((k) => [k, get(k).trim()])) as AdValues;

/** Kontrola formulára pred volaním databázy (databáza kontroluje rozsahy znova). */
export function parseAdForm(v: AdValues): { error: string } | { data: AdData } {
  if (!v.title || v.title.length > 200) return { error: 'Uveďte názov inzerátu (najviac 200 znakov).' };
  if (v.description.length > 10_000) return { error: 'Popis je príliš dlhý (najviac 10 000 znakov).' };
  if (!isTransaction(v.transaction)) return { error: 'Vyberte predaj alebo prenájom.' };
  if (v.property_type && !isPropertyType(v.property_type)) return { error: 'Vyberte typ nehnuteľnosti.' };
  if (v.locality.length > 120 || v.street.length > 200) return { error: 'Obec alebo ulica je príliš dlhá.' };
  if (v.condition && !CONDITIONS.some((c) => c.value === v.condition)) return { error: 'Vyberte stav nehnuteľnosti.' };
  if (v.energy_class && !(ENERGY_CLASSES as readonly string[]).includes(v.energy_class)) return { error: 'Vyberte energetickú triedu.' };
  const bad: string[] = [];
  const num = (key: keyof AdValues, label: string, min: number, max: number, test: (n: number) => boolean = () => true): number | null => {
    const raw = v[key].replace(/\s/g, '').replace(',', '.');
    if (raw === '') return null;
    const n = Number(raw);
    if (Number.isFinite(n) && n >= min && n <= max && test(n)) return n;
    bad.push(label);
    return null;
  };
  const data: AdData = {
    title: v.title, description: v.description || null, transaction: v.transaction, property_type: v.property_type || null,
    locality: v.locality || null, street: v.street || null,
    price: num('price', 'cena', 0.01, 999_999_999), price_on_request: v.price_on_request === '1',
    area_m2: num('area_m2', 'úžitková plocha', 0.01, 9_999_999), land_area_m2: num('land_area_m2', 'plocha pozemku', 0.01, 9_999_999),
    rooms: num('rooms', 'počet izieb', 0.5, 50, (n) => Number.isInteger(n * 2)), floor: num('floor', 'poschodie', -5, 100, Number.isInteger),
    condition: v.condition || null, energy_class: v.energy_class || null,
  };
  return bad.length > 0 ? { error: `Skontrolujte: ${bad.join(', ')}.` } : { data };
}

/** Čo inzerátu chýba, aby mohol ísť na portál. Rovnaké podmienky vynucuje set_listing_portal v databáze. */
export function missingForPortal(a: Ad, photos: number): string[] {
  const out: string[] = [];
  if (!a.description) out.push('popis');
  if (!a.property_type) out.push('typ nehnuteľnosti');
  if (!a.locality) out.push('obec');
  if (a.price == null && !a.price_on_request) out.push('cena');
  if (a.area_m2 == null && a.land_area_m2 == null) out.push('plocha');
  if (photos === 0) out.push('aspoň jedna fotka');
  return out;
}

const n = (v: number) => new Intl.NumberFormat('sk-SK').format(v).replace(/\s/g, ' ');
export const adPrice = (a: Pick<Ad, 'price' | 'price_on_request' | 'transaction'>): string =>
  a.price != null && !a.price_on_request ? `${n(a.price)} €${a.transaction === 'prenajom' ? ' mesačne' : ''}` : a.price_on_request ? 'Cena dohodou' : 'Cena nezadaná';

export interface AdContact { name: string | null; phone: string | null; company: string | null; ico: string | null }

/**
 * Text inzerátu na vloženie na portál. Ulica sa zámerne neuvádza. Bazoš od firiem vyžaduje na konci názov a IČO
 * a zakazuje adresu webu v texte, preto sa tam odkazy z popisu vynechajú.
 */
export function portalText(a: Ad, portal: Portal, c: AdContact): string {
  const facts: string[] = [
    `Typ: ${propertyTypeLabel(a.property_type)}, ${transactionLabel(a.transaction).toLowerCase()}`,
    ...(a.locality ? [`Obec: ${a.locality}`] : []),
    ...(a.area_m2 != null ? [`Úžitková plocha: ${n(a.area_m2)} m²`] : []),
    ...(a.land_area_m2 != null ? [`Pozemok: ${n(a.land_area_m2)} m²`] : []),
    ...(a.rooms != null ? [`Počet izieb: ${n(a.rooms)}`] : []),
    ...(a.floor != null ? [`Poschodie: ${a.floor}`] : []),
    ...(a.condition ? [`Stav: ${CONDITIONS.find((x) => x.value === a.condition)?.label ?? a.condition}`] : []),
    ...(a.energy_class ? [`Energetická trieda: ${a.energy_class}`] : []),
    `Cena: ${adPrice(a)}`,
  ];
  let body = a.description ?? '';
  if (portal === 'bazos') body = body.replace(/\b(?:https?:\/\/|www\.)\S+/gi, '').replace(/[ \t]+\n/g, '\n').replace(/ {2,}/g, ' ').trim();
  const contact = [c.name, c.phone].filter(Boolean).join(', ');
  const company = c.company ? `${c.company}${c.ico ? `, IČO: ${c.ico.replace(/\s/g, '')}` : ''}` : '';
  return [body, facts.join('\n'), contact && `Kontakt: ${contact}`, company].filter(Boolean).join('\n\n');
}

/** Nevyriešená zmena z dennej kontroly webu ako rozdiel Rozia / web (rovnaké pravidlá ako sync_web_listings v migrácii 0043). */
export function webDiff(a: Pick<Ad, 'status' | 'price' | 'price_on_request' | 'transaction' | 'web_status' | 'web_price' | 'web_price_on_request' | 'web_changed_at'>): { label: string; crm: string; web: string }[] {
  if (!a.web_changed_at || !a.web_status) return [];
  const closed = (s: AdStatus) => s === 'predany' || s === 'stiahnuty';
  const out: { label: string; crm: string; web: string }[] = [];
  if (a.web_status !== a.status && !(closed(a.web_status) && closed(a.status))) {
    out.push({ label: 'Stav', crm: AD_STATUS_LABEL[a.status], web: a.web_status === 'stiahnuty' ? 'Už nie je v ponuke' : AD_STATUS_LABEL[a.web_status] });
  }
  if (!closed(a.web_status) && a.web_price_on_request != null && (a.web_price !== a.price || a.web_price_on_request !== a.price_on_request)) {
    out.push({ label: 'Cena', crm: adPrice(a), web: adPrice({ price: a.web_price, price_on_request: a.web_price_on_request, transaction: a.transaction }) });
  }
  return out;
}

export const thumbPath = (path: string): string => path.replace(/\.jpg$/, '-m.jpg');

export const AD_TABS = [
  { value: 'ponuka', label: 'V ponuke' },
  { value: 'rozpracovany', label: 'Rozpracované' },
  { value: 'predany', label: 'Predané' },
  { value: 'stiahnuty', label: 'Stiahnuté' },
  { value: 'vsetky', label: 'Všetky' },
] as const;
export type AdTab = (typeof AD_TABS)[number]['value'];
export const parseAdTab = (v: string | undefined): AdTab => AD_TABS.find((t) => t.value === v)?.value ?? 'ponuka';
export const statusesFor = (tab: AdTab): AdStatus[] | null => (tab === 'vsetky' ? null : tab === 'ponuka' ? ['aktivny', 'rezervovany'] : [tab]);

export const typeOptions = PROPERTY_TYPES;
export const transactionOptions = TRANSACTIONS;
