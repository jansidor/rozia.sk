/**
 * Hotové správy z mobilu: potvrdenie obhliadky, pripomienka deň vopred, poďakovanie po obhliadke.
 * Rozia nič neposiela. Maklér ťukne, otvorí sa WhatsApp alebo SMS s vyplneným textom a odošle ho zo svojho telefónu.
 * V texte sa systém nespomína, maklér píše za seba.
 */

export type QuickKind = 'potvrdenie' | 'pripomienka' | 'podakovanie';

export const QUICK_KIND_LABEL: Record<QuickKind, string> = { potvrdenie: 'Potvrdenie obhliadky', pripomienka: 'Pripomienka deň vopred', podakovanie: 'Poďakovanie po obhliadke' };
export const QUICK_KINDS: QuickKind[] = ['potvrdenie', 'pripomienka', 'podakovanie'];

/**
 * Telefón v medzinárodnom tvare iba z číslic (421911222333), ako ho chce WhatsApp (wa.me). Bez „+“ a medzier.
 * Slovenské čísla s 0 na začiatku dostanú predvoľbu 421, zahraničné (+420, 0043…) ostanú. Neplatné číslo dá null.
 */
export function intlPhoneDigits(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let s = raw.trim().replace(/\(0\)/g, '').replace(/[^\d+]/g, '');
  if (s.startsWith('+')) s = s.slice(1).replace(/\+/g, '');
  else if (s.startsWith('00')) s = s.slice(2);
  else if (s.startsWith('0')) s = `421${s.slice(1)}`;
  else if (!s.startsWith('421')) return null;
  s = s.replace(/\+/g, '');
  if (s.startsWith('4210')) s = `421${s.slice(4)}`; // „+421 0911…“ s nadbytočnou nulou
  if (!/^\d{9,15}$/.test(s)) return null;
  if (s.startsWith('421') && s.length !== 12 && s.length !== 11) return null; // SK: 9 číslic (mobil) alebo 8 (pevná v malom kóde)
  return s;
}

/** Odkaz, ktorý otvorí WhatsApp s predvyplneným textom. Bez čísla null. */
export function whatsappHref(phone: string | null | undefined, text: string): string | null {
  const d = intlPhoneDigits(phone);
  return d ? `https://wa.me/${d}?text=${encodeURIComponent(text)}` : null;
}

/** Odkaz na SMS. `?&body=` funguje na iPhone aj Androide (rovnako ako v Správe pre predávajúceho). */
export function smsHref(phone: string | null | undefined, text: string): string | null {
  const d = intlPhoneDigits(phone);
  return d ? `sms:+${d}?&body=${encodeURIComponent(text)}` : null;
}

const DAY_ACC = ['v nedeľu', 'v pondelok', 'v utorok', 'v stredu', 'vo štvrtok', 'v piatok', 'v sobotu'];

/** „dnes“, „zajtra“ alebo „v piatok 27. 12.“ podľa dátumu RRRR-MM-DD voči dnešku (Bratislava). */
export function whenLabel(date: string, today: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return '';
  if (date === today) return 'dnes';
  const d = new Date(`${date}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return '';
  const t = new Date(`${today}T12:00:00Z`);
  if (Math.round((d.getTime() - t.getTime()) / 86_400_000) === 1) return 'zajtra';
  return `${DAY_ACC[d.getUTCDay()]} ${d.getUTCDate()}. ${d.getUTCMonth() + 1}.`;
}

export interface QuickInput {
  kind: QuickKind;
  clientName?: string | null;
  brokerName?: string | null;
  /** RRRR-MM-DD */
  date?: string | null;
  /** HH:MM */
  time?: string | null;
  address?: string | null;
  today: string;
}

const clean = (s: string | null | undefined, max: number) => (s ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/** Zloží text správy. Chýbajúci čas alebo adresa sa vynechajú, aby veta dávala zmysel. */
export function buildQuickMessage(i: QuickInput): string {
  const name = clean(i.clientName, 60);
  const broker = clean(i.brokerName, 60);
  const addr = clean(i.address, 120);
  const time = /^([01]\d|2[0-3]):[0-5]\d/.test(i.time ?? '') ? (i.time as string).slice(0, 5) : '';
  const when = i.date ? whenLabel(i.date, i.today) : '';
  const at = [when, time ? `o ${time}` : ''].filter(Boolean).join(' ');
  const place = addr ? ` na adrese ${addr}` : '';
  const hello = name ? `Dobrý deň, ${name},` : 'Dobrý deň,';
  const sign = broker ? `\nS pozdravom\n${broker}` : '\nS pozdravom';
  let body: string;
  if (i.kind === 'potvrdenie') {
    body = `potvrdzujem obhliadku${at ? ` ${at}` : ''}${place}. Ak Vám termín nevyhovuje, dajte mi prosím vedieť a dohodneme iný.`;
  } else if (i.kind === 'pripomienka') {
    body = `pripomínam Vám obhliadku${at ? ` ${at}` : ' zajtra'}${place}. Ak by sa niečo zmenilo, ozvite sa mi prosím.`;
  } else {
    body = `ďakujem, že ste si na obhliadku${addr ? ` na adrese ${addr}` : ''} našli čas. Ak máte otázky alebo chcete ďalší krok, stačí mi napísať alebo zavolať.`;
  }
  return `${hello} ${body}${sign}`.slice(0, 600);
}

/** Predvolený druh správy podľa termínu: v minulosti poďakovanie, zajtra pripomienka, inak potvrdenie. */
export function defaultKind(date: string | null | undefined, today: string): QuickKind {
  if (!date) return 'potvrdenie';
  if (date < today) return 'podakovanie';
  return whenLabel(date, today) === 'zajtra' ? 'pripomienka' : 'potvrdenie';
}
