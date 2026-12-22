'use client';

import { useId, useMemo, useState } from 'react';
import { groupBySection, type TemplateRow } from '@/lib/crm/templates';
import { inputStyles } from '@/components/ui/field';

export function TemplateLibrary({ rows }: { rows: TemplateRow[] }) {
  const [q, setQ] = useState('');
  const id = useId();
  const groups = useMemo(() => groupBySection(rows, q), [rows, q]);
  const total = groups.reduce((n, g) => n + g.items.length, 0);

  return (
    <div className="space-y-4">
      <div>
        <label htmlFor={id} className="mb-1 block text-base font-medium">Hľadať šablónu</label>
        <input id={id} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Napr. predaj, rezervácia, plyn, byt…" autoComplete="off" className={inputStyles} />
        <p className="mt-1 text-base text-muted" aria-live="polite">{q.trim() ? `Nájdených: ${total}` : `Šablón v knižnici: ${total}`}</p>
      </div>
      {groups.length === 0 ? (
        <p className="rounded-2xl border border-subtle bg-white p-4 text-base text-muted shadow-card">Nič sa nenašlo. Skúste kratší výraz.</p>
      ) : (
        groups.map((g) => (
          <section key={g.section} className="rounded-2xl border border-subtle bg-white p-4 shadow-card" aria-label={g.section}>
            <h2 className="text-lg font-semibold">{g.section} <span className="text-base font-normal text-muted">({g.items.length})</span></h2>
            <ul className="mt-2 space-y-1">
              {g.items.map((t) => (
                <li key={t.code}>
                  <a href={`/crm/sablony/${t.code}/`} className="text-green-700 underline hover:text-green-950" download>{t.title}</a>{' '}
                  <span className="text-base text-muted">{t.format.toUpperCase()}{t.version > 1 ? ` · verzia ${t.version}` : ''}</span>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
