import type { PushPayload } from './push-payload';

/**
 * Ranný prehľad do telefónu: jedno upozornenie denne s POČTAMI (obhliadky, úlohy na dnes, po termíne, lehoty náborov, nové dopyty na zavolanie).
 * Text sa zobrazí aj na zamknutej obrazovke, preto neobsahuje meno, kontakt ani názov náboru, len počty a odkaz na Prehľad.
 * Ak maklér nemá nič na dnes, vráti sa null a neposiela sa nič.
 */
export interface MorningCounts { visitsToday?: number; tasksToday: number; tasksOverdue: number; deadlines: number; newLeads: number }

/** Obhliadka = dnešná úloha s časom a slovom „obhliad“ v názve (samostatný druh úlohy Rozia nemá). */
export const isVisitTask = (t: { title: string; due_time: string | null }): boolean => t.due_time !== null && /obhliad/i.test(t.title);

/** Slovenské tvary podľa počtu: 1 / 2 až 4 / 0 a 5+. */
const plural = (n: number, one: string, few: string, many: string): string => `${n} ${n === 1 ? one : n >= 2 && n <= 4 ? few : many}`;

export function morningPush(c: MorningCounts): PushPayload | null {
  const parts = [
    (c.visitsToday ?? 0) > 0 && `${plural(c.visitsToday!, 'obhliadka', 'obhliadky', 'obhliadok')} dnes`,
    c.tasksToday > 0 && `${plural(c.tasksToday, 'úloha', 'úlohy', 'úloh')} na dnes`,
    c.tasksOverdue > 0 && `${plural(c.tasksOverdue, 'úloha', 'úlohy', 'úloh')} po termíne`,
    c.deadlines > 0 && plural(c.deadlines, 'lehota náboru', 'lehoty náborov', 'lehôt náborov'),
    c.newLeads > 0 && `${plural(c.newLeads, 'nový dopyt', 'nové dopyty', 'nových dopytov')} na zavolanie`,
  ].filter((p): p is string => typeof p === 'string');
  if (parts.length === 0) return null;
  const body = `${parts.join(', ')}.`;
  return { title: 'Dnes v Rozii', body: body.charAt(0).toUpperCase() + body.slice(1), url: '/crm/', tag: 'morning' };
}
