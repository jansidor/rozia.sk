/** Narodeniny na Prehľade (upcoming_birthdays, 0064). Čisté funkcie, aby sa dali testovať. */
export interface Birthday { kind: 'kolega' | 'klient'; who: string; on_date: string; entity_id: string }

const DAY = 86_400_000;

/** Počet dní od dnes (YYYY-MM-DD) do dátumu narodenín, 0 = dnes. */
export function daysUntilBirthday(on: string, today: string): number {
  return Math.round((Date.parse(`${on}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY);
}

export function birthdayLabel(days: number): string {
  if (days <= 0) return 'dnes';
  if (days === 1) return 'zajtra';
  return days >= 2 && days <= 4 ? `o ${days} dni` : `o ${days} dní`;
}

/** Odkaz z riadku: klient na kartu klienta, kolega nikam (nemá verejný detail). */
export const birthdayHref = (b: Birthday): string | null => (b.kind === 'klient' ? `/crm/klienti/${b.entity_id}/` : null);

/** Dátum narodenia z formulára: prázdny = zmazať (null), neplatný = undefined. */
export function parseBirthInput(raw: string): string | null | undefined {
  const v = raw.trim();
  if (!v) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return undefined;
  const d = new Date(`${v}T12:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) return undefined;
  return v;
}
