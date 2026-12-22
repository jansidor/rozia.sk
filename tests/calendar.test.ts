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
  it('dlhý riadok sa zalomí na 75 oktetov', () => {
    const ics = buildIcs([t({ id: '1', title: 'ž'.repeat(120), due_date: '2026-12-31' })]);
    for (const line of ics.split('\r\n')) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
  });
});
