import { describe, expect, it } from 'vitest';
import { isVisitTask, morningPush } from '@/lib/crm/morning-push';
import { isCrmUrl } from '@/lib/crm/push-payload';

const zero = { tasksToday: 0, tasksOverdue: 0, deadlines: 0, newLeads: 0 };

describe('ranný prehľad do telefónu', () => {
  it('bez práce na dnes neposiela nič', () => {
    expect(morningPush(zero)).toBeNull();
  });
  it('počty so správnymi tvarmi', () => {
    expect(morningPush({ ...zero, tasksToday: 1 })!.body).toBe('1 úloha na dnes.');
    expect(morningPush({ tasksToday: 3, tasksOverdue: 1, deadlines: 2, newLeads: 5 })!.body)
      .toBe('3 úlohy na dnes, 1 úloha po termíne, 2 lehoty náborov, 5 nových dopytov na zavolanie.');
    expect(morningPush({ ...zero, tasksToday: 7 })!.body).toBe('7 úloh na dnes.');
    expect(morningPush({ ...zero, deadlines: 1 })!.body).toBe('1 lehota náboru.');
  });
  it('obhliadky sa počítajú osobitne', () => {
    expect(morningPush({ ...zero, visitsToday: 2, tasksToday: 1 })!.body).toBe('2 obhliadky dnes, 1 úloha na dnes.');
    expect(isVisitTask({ title: 'Obhliadka Ružomberok', due_time: '10:00:00' })).toBe(true);
    expect(isVisitTask({ title: 'Obhliadka', due_time: null })).toBe(false);
    expect(isVisitTask({ title: 'Zavolať', due_time: '10:00:00' })).toBe(false);
  });
  it('odkaz vedie do CRM a text nemá osobné údaje', () => {
    const p = morningPush({ tasksToday: 2, tasksOverdue: 0, deadlines: 1, newLeads: 1 })!;
    expect(isCrmUrl(p.url)).toBe(true);
    expect(JSON.stringify(p)).not.toMatch(/@|\d{6}/);
    expect(p.tag).toBe('morning');
  });
});
