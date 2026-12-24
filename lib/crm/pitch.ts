/**
 * Podklad na získanie náboru: PDF pre majiteľa nehnuteľnosti (odhad ceny, postup predaja, predstavenie makléra).
 * Čistá logika bez databázy. Nič sa nevymýšľa: čo systém o makléroví nevie, doplní maklér vo formulári, inak sa riadok vynechá.
 */

export const PITCH_INTRO_MAX = 700;
export const PITCH_LINE_MAX = 200;

/** Postup predaja po slovensky pre majiteľa; zodpovedá 7 krokom obchodu v Rozii (lib/crm/deal.ts), bez sľubov o trvaní. */
export const PITCH_STEPS: { title: string; text: string }[] = [
  { title: 'Dohoda a príprava', text: 'Podpíšeme zmluvu o sprostredkovaní, overíme list vlastníctva, nafotíme nehnuteľnosť a pripravíme inzerát.' },
  { title: 'Obhliadky a rezervácia', text: 'Predstavíme nehnuteľnosť záujemcom, o každej obhliadke vás informujeme. S vybraným kupujúcim podpíšete rezervačnú zmluvu.' },
  { title: 'Úhrada rezervácie', text: 'Kupujúci uhradí rezervačný poplatok a vyrieši financovanie, napríklad hypotéku.' },
  { title: 'Kúpna zmluva', text: 'Pripravíme kúpnu zmluvu, skontroluje ju advokát a obe strany ju podpíšu s úradne overenými podpismi. Kúpna cena sa zabezpečí v úschove alebo bankou.' },
  { title: 'Vklad do katastra', text: 'Podáme návrh na vklad vlastníckeho práva a sledujeme konanie na katastri.' },
  { title: 'Odovzdanie nehnuteľnosti', text: 'Odovzdáme nehnuteľnosť s protokolom, zapíšeme stavy meračov a pomôžeme s prepisom energií.' },
  { title: 'Uzavretie obchodu', text: 'Kúpna cena sa vyplatí vám ako predávajúcemu a obchod sa uzavrie.' },
];

export const ESTIMATE_NOTE =
  'Vychádza z údajov, ktoré ste zadali, a z porovnania s trhom. Nie je znaleckým posudkom ani ponukou na kúpu. Presnejšiu cenu určíme po obhliadke nehnuteľnosti.';

export interface PitchOptions {
  /** Voľné predstavenie makléra, píše ho maklér. */
  intro: string;
  /** Napr. „Realitnému maklérovi sa venujem od roku 2019“; píše maklér. */
  experience: string;
  /** Napr. podmienky odmeny; píše maklér, systém žiadnu odmenu neuvádza. */
  terms: string;
}

const clean = (v: string | string[] | undefined, max: number): string =>
  (Array.isArray(v) ? v[0] ?? '' : v ?? '')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f<>]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim()
    .slice(0, max);

/** Voliteľné texty z adresy stránky (formulár GET), oreže dĺžky a vyhodí riadiace znaky. */
export function parsePitchOptions(q: Record<string, string | string[] | undefined>): PitchOptions {
  return { intro: clean(q.predstavenie, PITCH_INTRO_MAX), experience: clean(q.prax, PITCH_LINE_MAX), terms: clean(q.podmienky, PITCH_LINE_MAX) };
}

export interface PitchInput {
  propertyLabel: string;
  locality: string | null;
  address: string | null;
  areaM2: number | null;
  estimateLow: number | null;
  estimateHigh: number | null;
  broker: { name: string; phone: string | null; email: string | null };
  options: PitchOptions;
  date: Date;
}

export interface PitchDoc {
  title: string;
  facts: { label: string; value: string }[];
  estimate: { text: string; note: string } | null;
  steps: typeof PITCH_STEPS;
  broker: { name: string; lines: string[]; intro: string };
  terms: string;
  dateText: string;
}

const eur = (n: number) => `${new Intl.NumberFormat('sk-SK', { maximumFractionDigits: 0 }).format(n).replace(/[\u00a0\u202f]/g, ' ')} €`;

/** Odhad ako rozsah; ak sú hranice prehodené alebo nezmyselné, nezobrazí sa nič. */
export function estimateText(low: number | null, high: number | null): string | null {
  const l = low != null && Number.isFinite(low) && low > 0 ? low : null;
  const h = high != null && Number.isFinite(high) && high > 0 ? high : null;
  if (l != null && h != null) return l <= h ? `${eur(l)} až ${eur(h)}` : `${eur(h)} až ${eur(l)}`;
  const one = l ?? h;
  return one == null ? null : `okolo ${eur(one)}`;
}

export function buildPitch(i: PitchInput): PitchDoc {
  const facts: { label: string; value: string }[] = [{ label: 'Typ nehnuteľnosti', value: i.propertyLabel }];
  if (i.address) facts.push({ label: 'Adresa', value: i.address });
  if (i.locality) facts.push({ label: 'Lokalita', value: i.locality });
  if (i.areaM2 != null && i.areaM2 > 0) facts.push({ label: 'Výmera', value: `${new Intl.NumberFormat('sk-SK', { maximumFractionDigits: 1 }).format(i.areaM2)} m²` });
  const est = estimateText(i.estimateLow, i.estimateHigh);
  const lines = [i.options.experience, i.broker.phone ? `Telefón: ${i.broker.phone}` : '', i.broker.email ? `E-mail: ${i.broker.email}` : ''].filter(Boolean);
  return {
    title: 'Ako predáme vašu nehnuteľnosť',
    facts,
    estimate: est ? { text: est, note: ESTIMATE_NOTE } : null,
    steps: PITCH_STEPS,
    broker: { name: i.broker.name, lines, intro: i.options.intro },
    terms: i.options.terms,
    dateText: new Intl.DateTimeFormat('sk-SK', { timeZone: 'Europe/Bratislava', day: 'numeric', month: 'numeric', year: 'numeric' }).format(i.date),
  };
}
