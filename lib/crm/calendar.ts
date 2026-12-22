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

/** Nesplnené úlohy s termínom ako udalosti (.ics): bez času celodenné, s časom jednohodinové v pásme Bratislava. Poznámka sa nepridáva: súbor putuje do cudzieho kalendára. */
export function buildIcs(tasks: CalTask[], now: Date = new Date(), deadlines: CalDeadline[] = [], opts: { subscribe?: boolean } = {}): string {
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
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
