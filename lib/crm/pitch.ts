/**
 * Podklad na získanie náboru: PDF pre majiteľa nehnuteľnosti (odhad ceny, postup predaja, predstavenie makléra).
 * Čistá logika bez databázy. Nič sa nevymýšľa: čo systém o makléroví nevie, doplní maklér vo formulári, inak sa riadok vynechá.
 */

export const PITCH_INTRO_MAX = 700;
export const PITCH_LINE_MAX = 200;

/** Postup predaja po slovensky pre majiteľa; zodpovedá 7 krokom obchodu v Rozii (lib/crm/deal.ts), bez sľubov o trvaní. */
export const PITCH_STEPS: { title: string; text: string }[] = [
  { title: 'Dohoda a príprava', text: 'Podpíše sa zmluva o sprostredkovaní, overí sa list vlastníctva a pripravia sa fotky a inzerát.' },
  { title: 'Obhliadky a rezervácia', text: 'Nehnuteľnosť sa predstavuje záujemcom na obhliadkach. S vybraným kupujúcim sa podpisuje rezervačná zmluva.' },
  { title: 'Úhrada rezervácie', text: 'Kupujúci uhradí rezervačný poplatok a rieši financovanie, napríklad hypotéku.' },
  { title: 'Kúpna zmluva', text: 'Zmluva sa pripraví podľa údajov z rezervačnej zmluvy a podpisuje sa s úradne overenými podpismi. Kúpna cena sa zabezpečuje v úschove alebo cez banku.' },
  { title: 'Vklad do katastra', text: 'Podáva sa návrh na vklad vlastníckeho práva na katastri a konanie sa sleduje až do povolenia vkladu.' },
  { title: 'Odovzdanie nehnuteľnosti', text: 'Nehnuteľnosť sa odovzdáva s preberacím protokolom (stavy meračov, kľúče) a následne sa prepíšu energie.' },
  { title: 'Uzavretie obchodu', text: 'Kúpna cena sa vyplatí predávajúcemu a obchod sa uzavrie.' },
];

export const STEPS_NOTE = 'Postup môže byť podľa typu nehnuteľnosti a dohody mierne odlišný. Ide o všeobecný prehľad, nie o záväzný harmonogram.';

export const ESTIMATE_NOTE =
  'Odhad je orientačný a vychádza z údajov, ktoré ste zadali, a z porovnania s trhom. Nie je znaleckým posudkom ani ponukou na kúpu. Presnejšiu cenu určíme po obhliadke nehnuteľnosti.';

export type PitchLogo = 'auto' | 'zakladne' | 'vianoce';
export const PITCH_LOGOS: Record<PitchLogo, { label: string; src: string }> = {
  auto: { label: 'Podľa obdobia (automaticky)', src: '' },
  zakladne: { label: 'Základné logo', src: '/najbyvanie-logo.png' },
  vianoce: { label: 'Vianočné logo', src: '/najbyvanie-logo-vianoce.png' },
};

export interface PitchOptions {
  /** Voľné predstavenie makléra, píše ho maklér. */
  intro: string;
  /** Napr. „Realitnému maklérovi sa venujem od roku 2019“; píše maklér. */
  experience: string;
  /** Napr. podmienky odmeny; píše maklér, systém žiadnu odmenu neuvádza. */
  terms: string;
  /** Logo: automaticky podľa obdobia, alebo základné či vianočné podľa výberu makléra. */
  logo: PitchLogo;
}

const clean = (v: string | string[] | undefined, max: number): string =>
  (Array.isArray(v) ? v[0] ?? '' : v ?? '')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f<>]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim()
    .slice(0, max);

/** Voliteľné texty z adresy stránky (formulár GET), oreže dĺžky a vyhodí riadiace znaky. */
export function parsePitchOptions(q: Record<string, string | string[] | undefined>): PitchOptions {
  return { intro: clean(q.predstavenie, PITCH_INTRO_MAX), experience: clean(q.prax, PITCH_LINE_MAX), terms: clean(q.podmienky, PITCH_LINE_MAX), logo: ((v) => (v === 'vianoce' || v === 'zakladne' ? v : 'auto'))(clean(q.logo, 20)) };
}

export interface PitchInput {
  propertyLabel: string;
  locality: string | null;
  address: string | null;
  areaM2: number | null;
  estimateLow: number | null;
  estimateHigh: number | null;
  broker: { name: string; phone: string | null; email: string | null; photoUrl?: string | null };
  options: PitchOptions;
  date: Date;
}

export interface PitchDoc {
  title: string;
  facts: { label: string; value: string }[];
  estimate: { text: string; note: string; low: number | null; high: number | null } | null;
  steps: typeof PITCH_STEPS;
  broker: { name: string; initials: string; photoUrl: string | null; phone: string | null; email: string | null; experience: string; intro: string };
  stepsNote: string;
  terms: string;
  logoSrc: string;
  /** Vianočné logo je vysoké (na výšku), potrebuje väčšiu lištu. */
  logoTall: boolean;
  dateText: string;
}

export const eurText = (n: number) => `${new Intl.NumberFormat('sk-SK', { maximumFractionDigits: 0 }).format(n).replace(/[\u00a0\u202f]/g, ' ')} €`;

/** Odhad ako rozsah; ak sú hranice prehodené alebo nezmyselné, nezobrazí sa nič. */
export function estimateText(low: number | null, high: number | null): string | null {
  const l = low != null && Number.isFinite(low) && low > 0 ? low : null;
  const h = high != null && Number.isFinite(high) && high > 0 ? high : null;
  if (l != null && h != null) return l <= h ? `${eurText(l)} až ${eurText(h)}` : `${eurText(h)} až ${eurText(l)}`;
  const one = l ?? h;
  return one == null ? null : `okolo ${eurText(one)}`;
}

export const initials = (name: string): string => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');

/** Vianočné logo od 1. decembra do 6. januára (dátum v Bratislave), inak základné. */
export function seasonalLogo(date: Date): Exclude<PitchLogo, 'auto'> {
  const [m, d] = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Bratislava', month: 'numeric', day: 'numeric' }).format(date).split('/').reverse().map(Number) as [number, number];
  return m === 12 || (m === 1 && d <= 6) ? 'vianoce' : 'zakladne';
}

export function buildPitch(i: PitchInput): PitchDoc {
  const facts: { label: string; value: string }[] = [{ label: 'Typ nehnuteľnosti', value: i.propertyLabel }];
  if (i.address) facts.push({ label: 'Adresa', value: i.address });
  if (i.locality) facts.push({ label: 'Lokalita', value: i.locality });
  if (i.areaM2 != null && i.areaM2 > 0) facts.push({ label: 'Výmera', value: `${new Intl.NumberFormat('sk-SK', { maximumFractionDigits: 1 }).format(i.areaM2)} m²` });
  const logo = i.options.logo === 'auto' ? seasonalLogo(i.date) : i.options.logo;
  const est = estimateText(i.estimateLow, i.estimateHigh);
  const lowHigh = i.estimateLow && i.estimateHigh ? ([Math.min(i.estimateLow, i.estimateHigh), Math.max(i.estimateLow, i.estimateHigh)] as const) : null;
  return {
    title: 'Predaj vašej nehnuteľnosti',
    facts,
    estimate: est ? { text: est, note: ESTIMATE_NOTE, low: lowHigh?.[0] ?? null, high: lowHigh?.[1] ?? null } : null,
    steps: PITCH_STEPS,
    stepsNote: STEPS_NOTE,
    broker: { name: i.broker.name, initials: initials(i.broker.name), photoUrl: i.broker.photoUrl ?? null, phone: i.broker.phone, email: i.broker.email, experience: i.options.experience, intro: i.options.intro },
    terms: i.options.terms,
    logoSrc: PITCH_LOGOS[logo].src,
    logoTall: logo === 'vianoce',
    dateText: new Intl.DateTimeFormat('sk-SK', { timeZone: 'Europe/Bratislava', day: 'numeric', month: 'numeric', year: 'numeric' }).format(i.date),
  };
}
