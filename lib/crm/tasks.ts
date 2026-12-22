/** Modul Úlohy (migrácia 0045): pripomienky a ďalšie kroky makléra. Čisté funkcie, aby sa dali testovať. */

export interface TaskRow {
  id: string;
  title: string;
  note: string | null;
  due_date: string | null;
  /** Čas v Bratislave (HH:MM:SS z databázy) alebo null; má zmysel len s termínom. */
  due_time: string | null;
  done_at: string | null;
  owner_id: string;
  client_id: string | null;
  mandate_id: string | null;
}

export type TaskGroupKey = 'po_termine' | 'dnes' | 'tento_tyzden' | 'neskor' | 'bez_terminu' | 'hotove';

export const TASK_GROUP_LABEL: Record<TaskGroupKey, string> = {
  po_termine: 'Po termíne',
  dnes: 'Dnes',
  tento_tyzden: 'Najbližších 7 dní',
  neskor: 'Neskôr',
  bez_terminu: 'Bez termínu',
  hotove: 'Hotové (posledných 14 dní)',
};
export const TASK_GROUP_ORDER: TaskGroupKey[] = ['po_termine', 'dnes', 'tento_tyzden', 'neskor', 'bez_terminu', 'hotove'];

/** Dnešný dátum v Bratislave ako RRRR-MM-DD (server beží v UTC, polnoc v SR sa posúva). */
export function todayBratislava(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Bratislava', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export const addDaysIso = (iso: string, days: number): string => addDays(iso, days);

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function groupOf(t: Pick<TaskRow, 'due_date' | 'done_at'>, today: string): TaskGroupKey {
  if (t.done_at) return 'hotove';
  if (!t.due_date) return 'bez_terminu';
  if (t.due_date < today) return 'po_termine';
  if (t.due_date === today) return 'dnes';
  if (t.due_date <= addDays(today, 7)) return 'tento_tyzden';
  return 'neskor';
}

/** Rozdelí úlohy do skupín. Hotové staršie ako 14 dní sa vynechajú, vnútri skupiny podľa termínu. */
export function groupTasks(tasks: TaskRow[], today: string): Record<TaskGroupKey, TaskRow[]> {
  const out: Record<TaskGroupKey, TaskRow[]> = { po_termine: [], dnes: [], tento_tyzden: [], neskor: [], bez_terminu: [], hotove: [] };
  const cutoff = Date.parse(`${addDays(today, -14)}T00:00:00Z`);
  for (const t of tasks) {
    const g = groupOf(t, today);
    if (g === 'hotove' && Date.parse(t.done_at as string) < cutoff) continue;
    out[g].push(t);
  }
  const byDue = (a: TaskRow, b: TaskRow) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') || (a.due_time ?? '24').localeCompare(b.due_time ?? '24') || a.title.localeCompare(b.title, 'sk');
  for (const k of TASK_GROUP_ORDER) out[k].sort(k === 'hotove' ? (a, b) => (b.done_at ?? '').localeCompare(a.done_at ?? '') : byDue);
  return out;
}

/** Počet úloh, ktoré treba riešiť dnes alebo sú po termíne (pre Prehľad a menu). */
export const dueCount = (tasks: TaskRow[], today: string): number =>
  tasks.filter((t) => !t.done_at && t.due_date !== null && t.due_date <= today).length;

/** Termín z formulára: prázdny = bez termínu, inak platný dátum RRRR-MM-DD. */
export function parseDue(raw: string): string | null | undefined {
  const v = raw.trim();
  if (!v) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return undefined;
  const d = new Date(`${v}T12:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v ? undefined : v;
}

export function dueLabel(due: string | null, today: string): string {
  if (!due) return 'Bez termínu';
  if (due === today) return 'Dnes';
  if (due === addDays(today, 1)) return 'Zajtra';
  const [y, m, d] = due.split('-');
  return `${Number(d)}. ${Number(m)}. ${y}`;
}

/** Čas z formulára (HH:MM): prázdny = bez času, neplatný = undefined. */
export function parseTime(raw: string): string | null | undefined {
  const v = raw.trim();
  if (!v) return null;
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : undefined;
}

/** Čas na zobrazenie (HH:MM) z hodnoty databázy, alebo prázdny text. */
export const timeLabel = (t: string | null | undefined): string => (t ? t.slice(0, 5) : '');
