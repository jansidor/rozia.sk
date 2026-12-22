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
