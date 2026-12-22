import type { Metadata } from 'next';
import { requireStaff } from '@/lib/crm/session';
import { Empty, Flash, PageTitle } from '@/components/crm-ui';
import { type TemplateRow } from '@/lib/crm/templates';
import { TemplateLibrary } from '@/components/template-library';

export const metadata: Metadata = { title: 'Šablóny' };

export default async function Templates({ searchParams }: { searchParams: Promise<{ chyba?: string }> }) {
  const { chyba } = await searchParams;
  const { supa } = await requireStaff('broker', 'admin');
  const { data, error } = await supa.from('document_templates').select('code, version, title, category, format').limit(1000);

  return (
    <>
      <PageTitle lead="Prázdne vzory dokumentov z knižnice NajBývania. Stiahnutím sa nič nevypĺňa ani neukladá ku klientovi.">Vzory dokumentov</PageTitle>
      <Flash error={chyba ?? (error ? 'Knižnicu sa nepodarilo načítať.' : undefined)} />
      {(data ?? []).length === 0 ? <Empty>Knižnica šablón je zatiaľ prázdna.</Empty> : <TemplateLibrary rows={(data ?? []) as TemplateRow[]} />}
    </>
  );
}
