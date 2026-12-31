/** Kalendár úloh (termíny z modulu Úlohy vrátane obhliadok) a export do .ics. Čisté funkcie, aby sa dali testovať. */
import { todayBratislava, type TaskRow } from './tasks';

export type CalTask = Pick<TaskRow, 'id' | 'title' | 'note' | 'due_date' | 'done_at'> & { due_time?: string | null };

/** Termín náboru v kalendári (rezervácia, zmluva...). `title` už obsahuje druh aj názov náboru. */
export interface CalDeadline { id: string; mandate_id: string; due_date: string; title: string }

export interface CalDay { date: string; inMonth: boolean; isToday: boolean; tasks: CalTask[]; deadlines: CalDeadline[] }

/** Mesiac z parametra ?m=RRRR-MM; neplatný alebo chýbajúci dá aktuálny mesiac v Bratislave. */
export function parseMonth(raw: string | undefined, now: Date = new Date()): { year: number; month: number } {
  const m = /^(\d{4})-(\d{2})$/.exec(raw ?? '');
  if (m) {
    const year = Number(m[1]), month = Number(m[2]);
    if (month >= 1 && month <= 12 && year >= 2000 && year <= 2100) return { year, month };
  }
  const [y, mo] = todayBratislava(now).split('-').map(Number);
  return { year: y!, month: mo! };
}

export const monthKey = (year: number, month: number): string => `${year}-${String(month).padStart(2, '0')}`;

export function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const i = year * 12 + (month - 1) + delta;
  return { year: Math.floor(i / 12), month: (i % 12) + 1 };
}

const MONTHS = ['január', 'február', 'marec', 'apríl', 'máj', 'jún', 'júl', 'august', 'september', 'október', 'november', 'december'];
export const monthLabel = (year: number, month: number): string => `${MONTHS[month - 1]} ${year}`;

const iso = (d: Date): string => d.toISOString().slice(0, 10);

/** Mriežka mesiaca od pondelka, plné týždne (35 alebo 42 dní). Úlohy sa zaradia podľa termínu. */
export function monthGrid(year: number, month: number, tasks: CalTask[], today: string, deadlines: CalDeadline[] = []): CalDay[] {
  const first = new Date(Date.UTC(year, month - 1, 1, 12));
  const offset = (first.getUTCDay() + 6) % 7;
  const start = new Date(first); start.setUTCDate(1 - offset);
  const last = new Date(Date.UTC(year, month, 0, 12));
  const total = Math.ceil((offset + last.getUTCDate()) / 7) * 7;
  const byDate = new Map<string, CalTask[]>();
  for (const t of tasks) if (t.due_date) byDate.set(t.due_date, [...(byDate.get(t.due_date) ?? []), t]);
  const dlByDate = new Map<string, CalDeadline[]>();
  for (const d of deadlines) dlByDate.set(d.due_date, [...(dlByDate.get(d.due_date) ?? []), d]);
  return Array.from({ length: total }, (_, i) => {
    const d = new Date(start); d.setUTCDate(start.getUTCDate() + i);
    const date = iso(d);
    const list = (byDate.get(date) ?? []).slice().sort((a, b) => Number(Boolean(a.done_at)) - Number(Boolean(b.done_at)) || (a.due_time ?? '24').localeCompare(b.due_time ?? '24') || a.title.localeCompare(b.title, 'sk'));
    return { date, inMonth: d.getUTCMonth() === month - 1, isToday: date === today, tasks: list, deadlines: (dlByDate.get(date) ?? []).slice().sort((a, b) => a.title.localeCompare(b.title, 'sk')) };
  });
}

const esc = (s: string): string => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Zalomí riadok na 75 oktetov podľa RFC 5545 (pokračovanie začína medzerou). Znaky UTF-8 sa nerozdeľujú. */
function fold(line: string): string {
  const out: string[] = [];
  let cur = '', bytes = 0, limit = 75;
  for (const ch of line) {
    const b = Buffer.byteLength(ch);
    if (bytes + b > limit) { out.push(cur); cur = ' '; bytes = 1; limit = 75; }
    cur += ch; bytes += b;
  }
  out.push(cur);
  return out.join('\r\n');
}

const nextDay = (date: string): string => { const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); return iso(d).replace(/-/g, ''); };

const VTIMEZONE_BRATISLAVA = [
  'BEGIN:VTIMEZONE', 'TZID:Europe/Bratislava',
  'BEGIN:STANDARD', 'DTSTART:19701025T030000', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'TZNAME:CET', 'END:STANDARD',
  'BEGIN:DAYLIGHT', 'DTSTART:19700329T020000', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'TZNAME:CEST', 'END:DAYLIGHT',
  'END:VTIMEZONE',
];

/** Nesplnené úlohy s termínom ako udalosti (.ics): bez času celodenné, s časom jednohodinové v pásme Bratislava. Poznámka sa nepridáva: súbor putuje do cudzieho kalendára. */
export function buildIcs(tasks: CalTask[], now: Date = new Date(), deadlines: CalDeadline[] = [], opts: { subscribe?: boolean; events?: CalEvent[] } = {}): string {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Rozia//CRM kalendar//SK', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Rozia'];
  // Odber: kalendáre sa podľa týchto údajov (nie vždy) obnovujú častejšie; Google si interval určuje sám.
  if (opts.subscribe) lines.push('METHOD:PUBLISH', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H');
  for (const t of tasks) {
    if (!t.due_date || t.done_at) continue;
    const day = t.due_date.replace(/-/g, '');
    const when = t.due_time
      ? [`DTSTART;TZID=Europe/Bratislava:${day}T${t.due_time.slice(0, 5).replace(':', '')}00`, 'DURATION:PT1H']
      : [`DTSTART;VALUE=DATE:${day}`, `DTEND;VALUE=DATE:${nextDay(t.due_date)}`];
    lines.push('BEGIN:VEVENT', `UID:${t.id}@rozia`, `DTSTAMP:${stamp}`, ...when, `SUMMARY:${esc(t.title)}`, 'END:VEVENT');
  }
  for (const d of deadlines) {
    const day = d.due_date.replace(/-/g, '');
    lines.push('BEGIN:VEVENT', `UID:${d.id}@rozia`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${day}`, `DTEND;VALUE=DATE:${nextDay(d.due_date)}`, `SUMMARY:${esc(d.title)}`, 'END:VEVENT');
  }
  if (opts.events) lines.push(...eventsToIcs(opts.events));
  // Udalosť s TZID musí mať v súbore aj definíciu pásma (RFC 5545), inak ju niektoré kalendáre (Outlook, Apple) posunú alebo odmietnu.
  if (lines.some((l) => l.includes('TZID=Europe/Bratislava'))) lines.splice(Math.max(0, lines.indexOf('BEGIN:VEVENT')), 0, ...VTIMEZONE_BRATISLAVA);
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

// ───────── Udalosti, pohľady a filtre (Mesiac, Týždeň, Zoznam) ─────────

export type EventCategory = 'private' | 'work' | 'vacation' | 'other' | 'viewing';
export type ItemCategory = EventCategory | 'task' | 'deadline';
export const EVENT_CATEGORIES: readonly EventCategory[] = ['private', 'work', 'vacation', 'other', 'viewing'];
export const isEventCategory = (v: string): v is EventCategory => (EVENT_CATEGORIES as readonly string[]).includes(v);

/** Názov a farby druhu. Farby sú v rodine Rozie (navy, svetlomodrá) a len tam, kde treba rozlíšiť druh, fialová, zelená, jantárová a sivá. Text na pozadí má kontrast aspoň 4,5:1. */
export const CATEGORY_META: Record<ItemCategory, { label: string; chip: string; dot: string }> = {
  work: { label: 'Pracovné', chip: 'bg-[#dfe7ff] text-[#16226b]', dot: 'bg-[#2a3fa8]' },
  private: { label: 'Súkromné', chip: 'bg-[#ede8ff] text-[#42258f]', dot: 'bg-[#7c5ce0]' },
  vacation: { label: 'Dovolenka', chip: 'bg-[#dcf3e6] text-[#14532d]', dot: 'bg-[#2e9d6a]' },
  other: { label: 'Nezaradené', chip: 'bg-[#e9ecf4] text-[#37405e]', dot: 'bg-[#7a84a0]' },
  viewing: { label: 'Obhliadka', chip: 'bg-[#fde8d7] text-[#7a2e0b]', dot: 'bg-[#e8712b]' },
  task: { label: 'Úlohy', chip: 'bg-[#e1efff] text-[#0b3f7d]', dot: 'bg-[#6fa8ff]' },
  deadline: { label: 'Termíny náborov', chip: 'bg-warning-bg text-warning', dot: 'bg-[#f0a020]' },
};
export const FILTER_ORDER: readonly ItemCategory[] = ['private', 'work', 'viewing', 'vacation', 'other', 'task', 'deadline'];

/** Riadok z crm_events_between (0077). */
export interface CalEvent {
  id: string; owner_id: string; owner_name: string; mine: boolean; title: string; note: string | null; category: EventCategory;
  start_date: string; end_date: string; start_time: string | null; end_time: string | null;
  /** Väzba na klienta a nábor (0092), vráti sa len majiteľovi udalosti. */
  client_id?: string | null; client_name?: string | null; mandate_id?: string | null; mandate_title?: string | null;
}

/** Jedna položka kalendára (udalosť, úloha alebo termín náboru), prenosná na klienta. */
export interface CalItem {
  key: string; cat: ItemCategory; title: string; start: string; end: string; time: string | null; endTime: string | null;
  href: string | null; eventId: string | null; mine: boolean; owner: string | null; note: string | null; done: boolean; overdue: boolean;
  clientId?: string | null; clientName?: string | null; mandateId?: string | null; mandateTitle?: string | null;
}

export type CalView = 'mesiac' | 'tyzden' | 'zoznam';
export const isCalView = (v: string | undefined): v is CalView => v === 'mesiac' || v === 'tyzden' || v === 'zoznam';

const hhmm = (t: string | null): string | null => (t ? t.slice(0, 5) : null);

export function buildItems(events: CalEvent[], tasks: CalTask[], deadlines: CalDeadline[], today: string): CalItem[] {
  const out: CalItem[] = [];
  for (const e of events) {
    out.push({ key: `e${e.id}`, cat: e.category, title: e.title, start: e.start_date, end: e.end_date, time: hhmm(e.start_time), endTime: hhmm(e.end_time),
      href: null, eventId: e.mine ? e.id : null, mine: e.mine, owner: e.mine ? null : e.owner_name, note: e.note, done: false, overdue: false,
      clientId: e.client_id ?? null, clientName: e.client_name ?? null, mandateId: e.mandate_id ?? null, mandateTitle: e.mandate_title ?? null });
  }
  for (const t of tasks) {
    if (!t.due_date) continue;
    out.push({ key: `t${t.id}`, cat: 'task', title: t.title, start: t.due_date, end: t.due_date, time: hhmm(t.due_time ?? null), endTime: null,
      href: '/crm/ulohy/', eventId: null, mine: true, owner: null, note: null, done: Boolean(t.done_at), overdue: !t.done_at && t.due_date < today });
  }
  for (const d of deadlines) {
    out.push({ key: `d${d.id}`, cat: 'deadline', title: d.title, start: d.due_date, end: d.due_date, time: null, endTime: null,
      href: `/crm/nabory/${d.mandate_id}/`, eventId: null, mine: true, owner: null, note: null, done: false, overdue: false });
  }
  return out;
}

/** Položky pripadajúce na deň (viacdňové udalosti sa ukážu v každom dni), bez času navrchu, potom podľa času. */
export function itemsOn(items: CalItem[], date: string): CalItem[] {
  return items.filter((i) => i.start <= date && date <= i.end)
    .sort((a, b) => Number(a.done) - Number(b.done) || (a.time ?? '').localeCompare(b.time ?? '') || a.title.localeCompare(b.title, 'sk'));
}

export interface DayCell { date: string; inMonth: boolean; isToday: boolean }

/** Rozsah dní mesiačnej mriežky (od pondelka, plné týždne) ako [od, do) pre dotaz. */
export function gridRange(year: number, month: number): { from: string; to: string; days: DayCell[] } {
  const g = monthGrid(year, month, [], '');
  const days = g.map(({ date, inMonth }) => ({ date, inMonth, isToday: false }));
  return { from: days[0]!.date, to: addDays(days[days.length - 1]!.date, 1), days };
}

export function addDays(date: string, delta: number): string {
  const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + delta); return iso(d);
}

/** Deň z parametra ?d=RRRR-MM-DD, neplatný dá `fallback`. */
export function parseDay(raw: string | undefined, fallback: string): string {
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return fallback;
  const d = new Date(`${raw}T12:00:00Z`);
  return Number.isNaN(d.getTime()) || iso(d) !== raw || d.getUTCFullYear() < 2000 || d.getUTCFullYear() > 2100 ? fallback : raw;
}

/** Sedem dní týždňa (od pondelka), v ktorom je `date`. */
export function weekDays(date: string, today: string): DayCell[] {
  const d = new Date(`${date}T12:00:00Z`);
  const start = addDays(date, -((d.getUTCDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => { const x = addDays(start, i); return { date: x, inMonth: true, isToday: x === today }; });
}

const DAY_NAMES = ['nedeľa', 'pondelok', 'utorok', 'streda', 'štvrtok', 'piatok', 'sobota'];
export const dayName = (date: string): string => DAY_NAMES[new Date(`${date}T12:00:00Z`).getUTCDay()]!;
export const shortDate = (date: string): string => `${Number(date.slice(8))}. ${Number(date.slice(5, 7))}.`;
export const weekLabel = (days: DayCell[]): string => `${shortDate(days[0]!.date)} – ${shortDate(days[6]!.date)} ${days[6]!.date.slice(0, 4)}`;

/** Udalosti do .ics (celodenné, alebo s časom v pásme Bratislava). Poznámka sa neexportuje; cudzie udalosti sa nikdy nepridajú (posiela sa len `mine`). */
export function eventsToIcs(events: CalEvent[]): string[] {
  const lines: string[] = [];
  for (const e of events) {
    if (!e.mine) continue;
    const s = e.start_date.replace(/-/g, '');
    lines.push('BEGIN:VEVENT', `UID:${e.id}@rozia`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')}`);
    if (e.start_time) {
      const t = (v: string) => v.slice(0, 5).replace(':', '') + '00';
      lines.push(`DTSTART;TZID=Europe/Bratislava:${s}T${t(e.start_time)}`);
      lines.push(e.end_time ? `DTEND;TZID=Europe/Bratislava:${e.end_date.replace(/-/g, '')}T${t(e.end_time)}` : 'DURATION:PT1H');
    } else {
      lines.push(`DTSTART;VALUE=DATE:${s}`, `DTEND;VALUE=DATE:${nextDay(e.end_date)}`);
    }
    lines.push(`SUMMARY:${esc(e.title)}`, 'END:VEVENT');
  }
  return lines;
}
