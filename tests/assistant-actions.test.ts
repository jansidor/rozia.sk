import { describe, expect, it } from 'vitest';
import { ACTION_TOOLS, mandateGaps, buildDeadline, buildEvent, buildTask, buildTaskDone, redactForModel } from '../lib/crm/assistant-actions';
import { ASSISTANT_SYSTEM } from '../lib/crm/assistant';

describe('AI pomocník: úlohy, kalendár, termíny', () => {
  it('úloha: dátum je povinný a čas sa kontroluje', () => {
    const ok = buildTask({ title: 'Zavolať predávajúcemu', due: '2027-01-05', time: '09:30' });
    expect('error' in ok).toBe(false);
    if ('error' in ok) return;
    expect(ok.change).toMatchObject({ title: 'Zavolať predávajúcemu', due: '2027-01-05', time: '09:30' });
    expect('error' in buildTask({ title: 'x' })).toBe(true);
    expect('error' in buildTask({ title: 'x', due: '2027-02-30' })).toBe(true);
    expect('error' in buildTask({ title: 'x', due: '2027-01-05', time: '25:00' })).toBe(true);
    expect('error' in buildTask({ title: '  ', due: '2027-01-05' })).toBe(true);
  });
  it('splnenie úlohy: nemení, čo už platí', () => {
    expect('error' in buildTaskDone({ title: 'a', done_at: null }, { done: false })).toBe(true);
    const b = buildTaskDone({ title: 'a', done_at: null }, {});
    expect('error' in b).toBe(false);
    if ('error' in b) return;
    expect(b.change.done).toBe('1');
    expect(buildTaskDone({ title: 'a', done_at: '2026-12-01T00:00:00Z' }, { done: false })).toMatchObject({ change: { done: '0' } });
  });
  it('udalosť: predvolený druh je pracovná, koniec nie pred začiatkom', () => {
    const e = buildEvent({ title: 'Obhliadka Trnava', start: '2027-01-07', start_time: '14:00', end_time: '15:00' });
    if ('error' in e) throw new Error(e.error);
    expect(e.change).toMatchObject({ category: 'work', end: '2027-01-07', start_time: '14:00' });
    expect('error' in buildEvent({ title: 'x', start: '2027-01-07', end: '2027-01-06' })).toBe(true);
    expect('error' in buildEvent({ title: 'x', start: '2027-01-07', end_time: '10:00' })).toBe(true);
    expect('error' in buildEvent({ title: 'x', start: '2027-01-07', category: 'tajne' })).toBe(true);
  });
  it('termín náboru: druh, dátum, popis pri inom, bez zmeny sa odmietne', () => {
    const d = buildDeadline('Byt Ružomberok', '2027-01-10', { kind: 'rezervacia', date: '2027-01-20' });
    if ('error' in d) throw new Error(d.error);
    expect(d.lines[0]?.from).toContain('10. 01. 2027');
    expect('error' in buildDeadline('x', null, { kind: 'ine', date: '2027-01-20' })).toBe(true);
    expect('error' in buildDeadline('x', '2027-01-20', { kind: 'kupna', date: '2027-01-20' })).toBe(true);
    expect('error' in buildDeadline('x', null, { kind: 'zle', date: '2027-01-20' })).toBe(true);
  });
  it('medzery náboru: LV, pracovný list a zástupný klient', () => {
    expect(mandateGaps({ client: { is_placeholder: false }, lv: { mandate_id: 'x' }, ws: [{ mandate_id: 'x' }] })).toEqual([]);
    expect(mandateGaps({ client: [{ is_placeholder: true }], lv: null, ws: [] })).toEqual(['lv', 'pracovny_list', 'klient']);
    expect(mandateGaps({ client: { is_placeholder: false }, lv: null, ws: [{ mandate_id: 'x' }] })).toEqual(['lv']);
  });
  it('údaje z databázy pre model sú bez telefónov a e-mailov', () => {
    const t = redactForModel('Zavolať Novák +421 905 123 456 alebo jan@example.com, RČ 850101/1234');
    expect(t).not.toMatch(/905|example\.com|850101/);
  });
  it('nástroje sú len pre makléra a admina a nič nemažú ani neposielajú', () => {
    expect(ASSISTANT_SYSTEM('broker')).toContain('get_my_day');
    expect(ASSISTANT_SYSTEM('lawyer')).not.toContain('get_my_day');
    for (const t of ACTION_TOOLS) expect(t.name).not.toMatch(/delete|send|mail/);
  });
});
