import { FileDown } from 'lucide-react';
import type { ReactNode } from 'react';

/** Obal formulára dokumentu: samostatný (rozbaľovací) alebo `bare` (v riadku zoznamu, kde nadpis a tlačidlo „Vytvoriť“ dáva riadok). */
export function DocShell({ bare, title, open = false, children }: { bare?: boolean; title: string; open?: boolean; children: ReactNode }) {
  if (bare) return <div className="mt-3">{children}</div>;
  return (
    <details className="mt-5 rounded-2xl bg-white p-4 ring-1 ring-subtle" open={open}>
      <summary className="flex min-h-11 cursor-pointer items-center gap-2 font-semibold">
        <FileDown aria-hidden className="size-5 text-green-700" /> {title}
      </summary>
      {children}
    </details>
  );
}
