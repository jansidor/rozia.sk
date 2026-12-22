/** Termíny náboru (migrácia 0049): koniec rezervácie, koniec zmluvy o sprostredkovaní, kúpna zmluva a iné. Čisté funkcie, aby sa dali testovať. */
export type DeadlineKind = 'rezervacia' | 'sprostredkovanie' | 'kupna' | 'ine';

export interface DeadlineRow { id: string; mandate_id: string; kind: DeadlineKind; due_date: string; label: string | null }

export const DEADLINE_KINDS: { value: DeadlineKind; label: string }[] = [
  { value: 'rezervacia', label: 'Rezervácia: lehota na kúpnu zmluvu' },
  { value: 'sprostredkovanie', label: 'Zmluva o sprostredkovaní: koniec platnosti' },
  { value: 'kupna', label: 'Kúpna zmluva: termín' },
  { value: 'ine', label: 'Iný termín' },
];

const KIND_TITLE: Record<DeadlineKind, string> = {
  rezervacia: 'Koniec rezervácie',
  sprostredkovanie: 'Koniec zmluvy o sprostredkovaní',
  kupna: 'Kúpna zmluva',
  ine: 'Termín',
};

export const isDeadlineKind = (v: string): v is DeadlineKind => DEADLINE_KINDS.some((k) => k.value === v);

/** Text do kalendára: „Koniec rezervácie: Byt Ružomberok“ alebo vlastný popis pri druhu ine. */
export function deadlineTitle(d: Pick<DeadlineRow, 'kind' | 'label'>, mandateTitle: string | null): string {
  const base = d.kind === 'ine' && d.label ? d.label : d.label ? `${KIND_TITLE[d.kind]} (${d.label})` : KIND_TITLE[d.kind];
  return mandateTitle ? `${base}: ${mandateTitle}` : base;
}

/** Dátum z odkazu generátora dokumentu (?termin=RRRR-MM-DD): platný dátum alebo null. */
export function isoDateOrNull(raw: string | null | undefined): string | null {
  const v = (raw ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T12:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v ? null : v;
}

export type UrgencyKey = 'po_termine' | 'dnes' | 'do_3_dni' | 'do_7_dni' | 'neskor';
export const URGENCY_ORDER: UrgencyKey[] = ['po_termine', 'dnes', 'do_3_dni', 'do_7_dni', 'neskor'];
export const URGENCY_LABEL: Record<UrgencyKey, string> = {
  po_termine: 'Po termíne',
  dnes: 'Dnes',
  do_3_dni: 'Najbližšie 3 dni',
  do_7_dni: 'Do 7 dní',
  neskor: 'Neskôr',
};

/** Počet dní od `today` po `due` (obe RRRR-MM-DD, záporné = po termíne). */
export function daysUntil(due: string, today: string): number {
  return Math.round((Date.parse(`${due}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);
}

export function urgencyOf(due: string, today: string): UrgencyKey {
  const d = daysUntil(due, today);
  if (d < 0) return 'po_termine';
  if (d === 0) return 'dnes';
  if (d <= 3) return 'do_3_dni';
  if (d <= 7) return 'do_7_dni';
  return 'neskor';
}

/** Slovensky: „dnes“, „zajtra“, „o 3 dni“, „pred 2 dňami“. */
export function daysPhrase(d: number): string {
  if (d === 0) return 'dnes';
  if (d === 1) return 'zajtra';
  if (d === -1) return 'včera';
  if (d > 0) return `o ${d} ${d >= 2 && d <= 4 ? 'dni' : 'dní'}`;
  const n = -d;
  return `pred ${n} dňami`;
}

export interface OpenDeadline { id: string; mandate_id: string; kind: DeadlineKind; label: string | null; due_date: string; mandateTitle: string; owner?: string }

/** Rozdelí termíny do skupín podľa naliehavosti, v skupine od najbližšieho. */
export function groupDeadlines<T extends { due_date: string; mandateTitle: string }>(rows: T[], today: string): Record<UrgencyKey, T[]> {
  const out: Record<UrgencyKey, T[]> = { po_termine: [], dnes: [], do_3_dni: [], do_7_dni: [], neskor: [] };
  for (const r of rows) out[urgencyOf(r.due_date, today)].push(r);
  for (const k of URGENCY_ORDER) out[k].sort((a, b) => a.due_date.localeCompare(b.due_date) || a.mandateTitle.localeCompare(b.mandateTitle, 'sk'));
  return out;
}

/** Koľko termínov je po lehote alebo do 3 dní (pre značku v menu). */
export const urgentCount = (rows: { due_date: string }[], today: string): number => rows.filter((r) => daysUntil(r.due_date, today) <= 3).length;
