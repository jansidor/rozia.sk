import Link from '@/components/crm-link';
import { AlertTriangle, CheckCircle2, CircleDashed } from 'lucide-react';
import type { ReactNode } from 'react';

export interface InputRow {
  label: string;
  state: 'ok' | 'warn' | 'missing';
  text: string;
  /** Jedno tlačidlo, ktoré podklad doplní (odkaz). */
  href?: string;
  cta?: string;
}

const ICON = {
  ok: <CheckCircle2 aria-hidden className="size-6 shrink-0 text-green-700" />,
  warn: <AlertTriangle aria-hidden className="size-6 shrink-0 text-warning" />,
  missing: <CircleDashed aria-hidden className="size-6 shrink-0 text-muted" />,
} as const;

/**
 * Prehľad podkladov náboru nad zoznamom zmlúv: čo má Rozia z LV, pracovného listu, klienta a predošlých dokumentov a čo chýba,
 * s jedným tlačidlom, ktoré to doplní. Čím viac podkladov, tým menej bodiek vo Worde.
 */
export function MandateInputs({ rows, children }: { rows: InputRow[]; children?: ReactNode }) {
  const todo = rows.filter((r) => r.state !== 'ok').length;
  return (
    <section aria-labelledby="podklady" className="mb-6 rounded-2xl border border-subtle bg-white p-4 shadow-card">
      <h2 id="podklady" className="text-lg font-semibold">Podklady na vyplnenie zmlúv{todo ? ` (${todo} na doplnenie)` : ' (všetko je hotové)'}</h2>
      <p className="mb-3 text-base text-muted">Čo Rozia nájde v týchto podkladoch, sama vpíše do zmlúv. Sumy a lehoty si doplníte pri zmluve.</p>
      <ul className="space-y-2">
        {rows.map((r) => (
          <li key={r.label} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-green-50 p-3">
            {ICON[r.state]}
            <span className="min-w-0 flex-1 basis-56">
              <span className="block text-base font-semibold">{r.label}</span>
              <span className="block text-base">{r.text}</span>
            </span>
            {r.href && r.state !== 'ok' && (
              <Link href={r.href} className="inline-flex min-h-11 items-center rounded-xl border-2 border-green-950 bg-white px-4 font-semibold hover:bg-green-100">{r.cta ?? 'Doplniť'}</Link>
            )}
            {r.href && r.state === 'ok' && r.cta && (
              <Link href={r.href} className="inline-flex min-h-11 items-center px-2 text-green-700 underline">{r.cta}</Link>
            )}
          </li>
        ))}
      </ul>
      {children}
    </section>
  );
}
