import { describe, expect, it } from 'vitest';
import { buildIcs, monthGrid, monthKey, monthLabel, parseMonth, shiftMonth, type CalTask } from '../lib/crm/calendar';

const t = (o: Partial<CalTask> & { id: string }): CalTask => ({ title: 'Úloha', note: null, due_date: null, done_at: null, ...o });

describe('kalendár', () => {
  it('mesiac z parametra, neplatný dá aktuálny', () => {
    expect(parseMonth('2026-12')).toEqual({ year: 2026, month: 12 });
    expect(parseMonth('2026-13', new Date('2027-02-10T10:00:00Z'))).toEqual({ year: 2027, month: 2 });
    expect(parseMonth(undefined, new Date('2026-12-31T23:30:00Z'))).toEqual({ year: 2027, month: 1 });
  });
  it('posun mesiaca cez hranicu roka', () => {
    expect(shiftMonth(2026, 12, 1)).toEqual({ year: 2027, month: 1 });
    expect(shiftMonth(2026, 1, -1)).toEqual({ year: 2025, month: 12 });
    expect(monthKey(2026, 3)).toBe('2026-03');
    expect(monthLabel(2026, 12)).toBe('december 2026');
  });
  it('mriežka začína pondelkom, má plné týždne a zaradí úlohy', () => {
    const g = monthGrid(2026, 12, [t({ id: 'a', due_date: '2026-12-22' }), t({ id: 'b', due_date: '2026-12-22', title: 'A', done_at: 'x' })], '2026-12-22');
    expect(g.length % 7).toBe(0);
    expect(g[0]!.date).toBe('2026-11-30');
    expect(g.at(-1)!.date).toBe('2027-01-03');
    const day = g.find((d) => d.date === '2026-12-22')!;
    expect(day.isToday).toBe(true);
    expect(day.tasks.map((x) => x.id)).toEqual(['a', 'b']);
    expect(g.find((d) => d.date === '2026-11-30')!.inMonth).toBe(false);
  });
  it('.ics obsahuje len nesplnené úlohy s termínom a escapuje text', () => {
    const ics = buildIcs([t({ id: '1', title: 'Obhliadka; Ružomberok, byt', due_date: '2026-12-31' }), t({ id: '2', due_date: '2026-12-30', done_at: 'x' }), t({ id: '3' })], new Date('2026-12-22T10:00:00Z'));
    expect(ics).toContain('DTSTART;VALUE=DATE:20261231');
    expect(ics).toContain('DTEND;VALUE=DATE:20270101');
    expect(ics).toContain('SUMMARY:Obhliadka\\; Ružomberok\\, byt');
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(ics.endsWith('\r\n')).toBe(true);
  });
  it('úloha s časom je jednohodinová udalosť v pásme Bratislava', () => {
    const ics = buildIcs([t({ id: '1', due_date: '2027-01-10', due_time: '14:30:00' })]);
    expect(ics).toContain('DTSTART;TZID=Europe/Bratislava:20270110T143000');
    expect(ics).toContain('DURATION:PT1H');
    expect(ics).not.toContain('DTEND');
  });
  it('súbor s časom obsahuje definíciu pásma pred prvou udalosťou, bez času ju nemá', () => {
    const timed = buildIcs([t({ id: '1', due_date: '2027-01-10', due_time: '14:30:00' })]);
    expect(timed).toContain('BEGIN:VTIMEZONE');
    expect(timed.indexOf('BEGIN:VTIMEZONE')).toBeLessThan(timed.indexOf('BEGIN:VEVENT'));
    expect(timed.match(/BEGIN:VTIMEZONE/g)).toHaveLength(1);
    expect(buildIcs([t({ id: '2', due_date: '2027-01-10' })])).not.toContain('VTIMEZONE');
  });
  it('v dni sú úlohy s časom pred úlohami bez času', () => {
    const g = monthGrid(2027, 1, [t({ id: 'b', due_date: '2027-01-10' }), t({ id: 'a', due_date: '2027-01-10', due_time: '09:00:00' })], '2027-01-01');
    expect(g.find((d) => d.date === '2027-01-10')!.tasks.map((x) => x.id)).toEqual(['a', 'b']);
  });
  it('dlhý riadok sa zalomí na 75 oktetov', () => {
    const ics = buildIcs([t({ id: '1', title: 'ž'.repeat(120), due_date: '2026-12-31' })]);
    for (const line of ics.split('\r\n')) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
  });
});

import { deadlineTitle, isoDateOrNull } from '../lib/crm/deadlines';
describe('termíny náboru v kalendári', () => {
  it('názov termínu', () => {
    expect(deadlineTitle({ kind: 'rezervacia', label: null }, 'Byt Ružomberok')).toBe('Koniec rezervácie: Byt Ružomberok');
    expect(deadlineTitle({ kind: 'ine', label: 'Obhliadka znalca' }, 'Dom Lisková')).toBe('Obhliadka znalca: Dom Lisková');
    expect(deadlineTitle({ kind: 'kupna', label: 'podpis' }, null)).toBe('Kúpna zmluva (podpis)');
  });
  it('dátum z odkazu generátora', () => {
    expect(isoDateOrNull('2027-02-28')).toBe('2027-02-28');
    expect(isoDateOrNull('2027-02-30')).toBeNull();
    expect(isoDateOrNull('28.2.2027')).toBeNull();
    expect(isoDateOrNull(null)).toBeNull();
  });
  it('termín je v mriežke a v .ics ako celodenná udalosť', () => {
    const dl = [{ id: 'd1', mandate_id: 'm1', due_date: '2027-01-15', title: 'Koniec rezervácie: Byt' }];
    const g = monthGrid(2027, 1, [], '2027-01-01', dl);
    expect(g.find((d) => d.date === '2027-01-15')!.deadlines).toHaveLength(1);
    const ics = buildIcs([], new Date('2026-12-22T10:00:00Z'), dl);
    expect(ics).toContain('UID:d1@rozia');
    expect(ics).toContain('DTSTART;VALUE=DATE:20270115');
    expect(ics).toContain('SUMMARY:Koniec rezervácie: Byt');
  });
});

describe('odber kalendára', () => {
  it('odber pridá obnovenie a vynechá poznámku, bez odberu hlavičky nie sú', () => {
    const tk = { id: '1', title: 'Obhliadka', note: 'tajné', due_date: '2026-12-31', done_at: null };
    const sub = buildIcs([tk], new Date('2026-12-22T10:00:00Z'), [], { subscribe: true });
    expect(sub).toContain('REFRESH-INTERVAL;VALUE=DURATION:PT1H');
    expect(sub).toContain('X-PUBLISHED-TTL:PT1H');
    expect(sub).not.toContain('tajné');
    expect(buildIcs([tk])).not.toContain('REFRESH-INTERVAL');
  });
  it('adresa odberu a tvar kódu', async () => {
    const { feedUrl, isFeedToken } = await import('../lib/crm/calendar-url');
    const tok = 'a'.repeat(48);
    expect(feedUrl('https://rozia.najbyvanie.sk/', tok)).toBe(`https://rozia.najbyvanie.sk/api/kalendar/${tok}/rozia.ics`);
    expect(feedUrl('https://rozia.najbyvanie.sk', tok, 'webcal')).toBe(`webcal://rozia.najbyvanie.sk/api/kalendar/${tok}/rozia.ics`);
    expect(isFeedToken(tok)).toBe(true);
    expect(isFeedToken('abc')).toBe(false);
    expect(isFeedToken(`${tok}x`)).toBe(false);
  });
  it('migrácia 0055: funkcie podľa kódu len pre server, žiadny grant pre anon', async () => {
    const { readFileSync } = await import('node:fs');
    const sql = readFileSync(new URL('../supabase/migrations/0055_calendar_feeds.sql', import.meta.url), 'utf8');
    expect(sql).toMatch(/revoke all on function calendar_feed_tasks\(text\) from public, anon, authenticated;\ngrant execute on function calendar_feed_tasks\(text\) to service_role;/);
    expect(sql).toMatch(/revoke all on function calendar_feed_deadlines\(text\) from public, anon, authenticated;\ngrant execute on function calendar_feed_deadlines\(text\) to service_role;/);
    expect(sql).not.toMatch(/to anon/);
    expect(sql).not.toMatch(/\bnote\b.*from crm_tasks/);
  });
});

import { addDays, buildItems, gridRange, itemsOn, parseDay, weekDays, type CalEvent } from '../lib/crm/calendar';

const ev = (o: Partial<CalEvent> & { id: string }): CalEvent => ({ owner_id: 'u', owner_name: 'Kolega', mine: true, title: 'Udalosť', note: null, category: 'work', start_date: '2026-12-24', end_date: '2026-12-24', start_time: null, end_time: null, ...o });

describe('kalendár: udalosti a pohľady', () => {
  it('viacdňová udalosť sa ukáže v každom dni a cudzia nenesie poznámku ani úpravu', () => {
    const items = buildItems([ev({ id: 'a', start_date: '2026-12-23', end_date: '2026-12-25', category: 'vacation' }), ev({ id: 'b', mine: false, note: null })], [], [], '2026-12-24');
    expect(itemsOn(items, '2026-12-24').map((i) => i.key)).toEqual(['ea', 'eb']);
    expect(itemsOn(items, '2026-12-26')).toHaveLength(0);
    expect(items.find((i) => i.key === 'eb')).toMatchObject({ eventId: null, owner: 'Kolega' });
  });
  it('úloha po termíne je označená, splnená nie', () => {
    const items = buildItems([], [t({ id: 'x', due_date: '2026-12-20' }), t({ id: 'y', due_date: '2026-12-20', done_at: 'z' })], [], '2026-12-24');
    expect(items.map((i) => i.overdue)).toEqual([true, false]);
  });
  it('týždeň začína pondelkom a dni sa posúvajú cez hranicu roka', () => {
    const w = weekDays('2026-12-24', '2026-12-24');
    expect(w[0]!.date).toBe('2026-12-21'); expect(w[6]!.date).toBe('2026-12-27'); expect(w[3]!.isToday).toBe(true);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
  it('rozsah mriežky a neplatný deň', () => {
    const g = gridRange(2026, 12);
    expect(g.from).toBe('2026-11-30'); expect(g.to).toBe('2027-01-04');
    expect(parseDay('2026-02-30', 'x')).toBe('x'); expect(parseDay('2026-12-24', 'x')).toBe('2026-12-24');
  });
  it('.ics obsahuje len moje udalosti, bez poznámky', () => {
    const out = buildIcs([], new Date('2026-12-24T10:00:00Z'), [], { events: [ev({ id: 'm', note: 'tajné', start_time: '09:00:00' }), ev({ id: 'c', mine: false })] });
    expect(out).toContain('UID:m@rozia'); expect(out).not.toContain('c@rozia'); expect(out).not.toContain('tajné');
    expect(out).toContain('DTSTART;TZID=Europe/Bratislava:20261224T090000');
  });
});
