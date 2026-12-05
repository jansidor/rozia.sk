/** Polia formulára „Údaje náboru“ a stav po odoslaní (pri chybe sa vrátia zadané hodnoty, aby sa nestratili). */
export const MANDATE_FIELDS = ['title', 'address', 'parcel_no', 'lv_no', 'area_m2', 'asking_price', 'commission_pct'] as const;
export type MandateField = (typeof MANDATE_FIELDS)[number];
export type MandateValues = Record<MandateField, string>;

export interface MandateFormState {
  error: string | null;
  ok: string | null;
  /** Hodnoty, ktoré maklér zadal (pri chybe); null = zobraziť uložené údaje. */
  values: MandateValues | null;
  /** Zvyšuje sa pri každej chybe, aby sa formulár znova vykreslil so zadanými hodnotami. */
  seq: number;
}

export const MANDATE_FORM_INITIAL: MandateFormState = { error: null, ok: null, values: null, seq: 0 };

export function mandateValues(data: FormData): MandateValues {
  return Object.fromEntries(MANDATE_FIELDS.map((k) => [k, String(data.get(k) ?? '')])) as MandateValues;
}
