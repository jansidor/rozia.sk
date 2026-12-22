import { describe, expect, it } from 'vitest';
import { dueCount, dueLabel, groupOf, groupTasks, parseDue, todayBratislava, type TaskRow } from '../lib/crm/tasks';
import { buildPipeline, expectedCommission, isStale, type PipelineRow } from '../lib/crm/pipeline';

const t = (over: Partial<TaskRow>): TaskRow => ({ id: 'x', title: 'T', note: null, due_date: null, due_time: null, done_at: null, owner_id: 'o', client_id: null, mandate_id: null, ...over });

describe('úlohy', () => {
  it('dnešný dátum je podľa Bratislavy, nie UTC', () => {
    expect(todayBratislava(new Date('2026-12-21T23:30:00Z'))).toBe('2026-12-22');
    expect(todayBratislava(new Date('2026-07-01T21:59:00Z'))).toBe('2026-07-01');
  });
  it('zaradí úlohy do skupín', () => {
    const today = '2026-12-22';
    expect(groupOf(t({ due_date: '2026-12-21' }), today)).toBe('po_termine');
    expect(groupOf(t({ due_date: today }), today)).toBe('dnes');
    expect(groupOf(t({ due_date: '2026-12-29' }), today)).toBe('tento_tyzden');
    expect(groupOf(t({ due_date: '2026-12-30' }), today)).toBe('neskor');
    expect(groupOf(t({}), today)).toBe('bez_terminu');
    expect(groupOf(t({ due_date: '2026-12-21', done_at: '2026-12-22T08:00:00Z' }), today)).toBe('hotove');
  });
  it('staré hotové úlohy sa vynechajú a skupiny sú zoradené', () => {
    const g = groupTasks([
      t({ id: 'a', title: 'B', due_date: '2026-12-25' }), t({ id: 'b', title: 'A', due_date: '2026-12-23' }),
      t({ id: 'c', done_at: '2026-12-20T10:00:00Z' }), t({ id: 'd', done_at: '2026-11-01T10:00:00Z' }),
    ], '2026-12-22');
    expect(g.tento_tyzden.map((x) => x.id)).toEqual(['b', 'a']);
    expect(g.hotove.map((x) => x.id)).toEqual(['c']);
  });
  it('počíta úlohy na dnes a po termíne', () => {
    expect(dueCount([t({ due_date: '2026-12-21' }), t({ due_date: '2026-12-22' }), t({ due_date: '2026-12-23' }), t({}), t({ due_date: '2026-12-20', done_at: '2026-12-20T10:00:00Z' })], '2026-12-22')).toBe(2);
  });
  it('termín z formulára', () => {
    expect(parseDue('')).toBeNull();
    expect(parseDue('2026-12-22')).toBe('2026-12-22');
    expect(parseDue('2026-02-30')).toBeUndefined();
    expect(parseDue('22.12.2026')).toBeUndefined();
  });
  it('popis termínu', () => {
    expect(dueLabel('2026-12-22', '2026-12-22')).toBe('Dnes');
    expect(dueLabel('2026-12-23', '2026-12-22')).toBe('Zajtra');
    expect(dueLabel('2027-01-05', '2026-12-22')).toBe('5. 1. 2027');
    expect(dueLabel(null, '2026-12-22')).toBe('Bez termínu');
  });
});

const p = (over: Partial<PipelineRow>): PipelineRow => ({ id: 'x', title: 'N', address: null, transaction: 'predaj', asking_price: 100000, commission_pct: 3, deal_step: 1, deal_step_at: null, updated_at: '2026-12-20T00:00:00Z', broker_id: 'b', ...over });

describe('pipeline', () => {
  const now = new Date('2026-12-22T12:00:00Z');
  it('očakávaná provízia je cena × %', () => {
    expect(expectedCommission(p({}))).toBe(3000);
    expect(expectedCommission(p({ asking_price: null }))).toBe(0);
  });
  it('zoskupí podľa kroku a označí stojace obchody', () => {
    const cols = buildPipeline([p({ id: 'a', deal_step: 2 }), p({ id: 'b', deal_step: 2, deal_step_at: '2026-11-01T00:00:00Z' }), p({ id: 'c', deal_step: 7 })], now);
    expect(cols).toHaveLength(7);
    expect(cols[1]?.rows.map((r) => r.id)).toEqual(['b', 'a']);
    expect(cols[1]?.stale).toBe(1);
    expect(cols[6]?.rows).toHaveLength(1);
    expect(isStale(p({ deal_step_at: '2026-12-10T00:00:00Z' }), now)).toBe(false);
  });
});

import { parseTime, timeLabel } from '../lib/crm/tasks';
describe('čas úlohy', () => {
  it('formulár a zobrazenie', () => {
    expect(parseTime('')).toBeNull();
    expect(parseTime('14:30')).toBe('14:30');
    expect(parseTime('24:00')).toBeUndefined();
    expect(parseTime('9:30')).toBeUndefined();
    expect(timeLabel('14:30:00')).toBe('14:30');
    expect(timeLabel(null)).toBe('');
  });
});
