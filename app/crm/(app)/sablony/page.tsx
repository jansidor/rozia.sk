import type { Metadata } from 'next';
import { requireStaff } from '@/lib/crm/session';
import { Empty, Flash, PageTitle } from '@/components/crm-ui';
import { groupLatest, type TemplateRow } from '@/lib/crm/templates';

export const metadata: Metadata = { title: 'Šablóny' };

export default async function Templates({ searchParams }: { searchParams: Promise<{ chyba?: string }> }) {
  const { chyba } = await searchParams;
  const { supa } = await requireStaff('broker', 'admin');
  const { data, error } = await supa.from('document_templates').select('code, version, title, category, format').limit(1000);
  const groups = groupLatest((data ?? []) as TemplateRow[]);

  return (
    <>
      <PageTitle lead="Prázdne šablóny dokumentov z knižnice NajBývania. Stiahnutím sa nič nevypĺňa ani neukladá ku klientovi.">Šablóny</PageTitle>
      <Flash error={chyba ?? (error ? 'Knižnicu sa nepodarilo načítať.' : undefined)} />
      {groups.length === 0 ? (
        <Empty>Knižnica šablón je zatiaľ prázdna.</Empty>
      ) : (
        <div className="space-y-4">
          {groups.map((g) => (
            <section key={g.category} className="rounded-2xl border border-subtle bg-white p-4 shadow-card" aria-label={g.category}>
              <h2 className="text-lg font-semibold">{g.category}</h2>
              <ul className="mt-2 space-y-1">
                {g.items.map((t) => (
                  <li key={t.code}>
                    <a href={`/crm/sablony/${t.code}/`} className="text-green-700 underline hover:text-green-950" download>{t.title}</a>{' '}
                    <span className="text-base text-muted">{t.format.toUpperCase()}{t.version > 1 ? ` · verzia ${t.version}` : ''}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
