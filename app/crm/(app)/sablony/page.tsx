import type { Metadata } from 'next';
import { requireStaff } from '@/lib/crm/session';
import { Empty, Flash, PageTitle } from '@/components/crm-ui';
import { type TemplateRow } from '@/lib/crm/templates';
import { TemplateLibrary } from '@/components/template-library';
import { Button } from '@/components/ui/button';
import { inputStyles } from '@/components/ui/field';
import { PROPERTY_TYPES, TRANSACTIONS, isPropertyType, isTransaction, propertyTypeLabel, transactionLabel } from '@/lib/crm/mandate';
import { suggestFor, type RuleRow, type TemplateInfo } from '@/lib/crm/doc-rules';

export const metadata: Metadata = { title: 'Šablóny' };

export default async function Templates({ searchParams }: { searchParams: Promise<{ chyba?: string; typ?: string; transakcia?: string }> }) {
  const { chyba, typ, transakcia } = await searchParams;
  const { supa } = await requireStaff('broker', 'admin');
  const type = isPropertyType(typ) ? typ : null;
  const tx = isTransaction(transakcia) ? transakcia : 'predaj';
  const [{ data, error }, { data: ruleRows }, { data: infoRows }] = await Promise.all([
    supa.from('document_templates').select('code, version, title, category, format').limit(1000),
    type ? supa.from('document_rules').select('template_code, requirement, when_cond, position, active, stage').limit(1000) : Promise.resolve({ data: null }),
    type ? supa.from('document_templates').select('code, family, title, version').limit(1000) : Promise.resolve({ data: null }),
  ]);
  const docs = type ? suggestFor((ruleRows ?? []) as RuleRow[], (infoRows ?? []) as TemplateInfo[], type, tx) : [];
  const must = docs.filter((d) => d.requirement === 'povinna');
  const advised = docs.filter((d) => d.requirement !== 'povinna');
  const row = (d: (typeof docs)[number]) => (
    <li key={d.code}>
      {d.missing ? <span className="font-medium">{d.code}</span> : <a href={`/crm/sablony/${d.code}/`} className="font-medium text-green-700 underline hover:text-green-950" download>{d.title ?? d.code}</a>}
      {d.missing && <span className="text-base text-muted"> · šablóna zatiaľ nie je v knižnici</span>}
    </li>
  );

  return (
    <>
      <PageTitle lead="Prázdne vzory dokumentov z knižnice. Stiahnutím sa nič nevypĺňa ani neukladá ku klientovi.">Vzory dokumentov</PageTitle>
      <Flash error={chyba ?? (error ? 'Knižnicu sa nepodarilo načítať.' : undefined)} />

      <section id="povinne" className="mb-6 rounded-2xl border border-subtle bg-white p-4 shadow-card" aria-labelledby="povinne-h">
        <h2 id="povinne-h" className="text-lg font-semibold">Čo je povinné a čo odporúčané</h2>
        <p className="mt-1 text-muted">Vyberte typ nehnuteľnosti a transakciu. Rovnaký zoznam platí pri nábore v Dokumentácii.</p>
        <form method="get" action="/crm/sablony/" className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <div><label htmlFor="typ" className="mb-1.5 block text-base font-medium">Typ nehnuteľnosti</label>
            <select id="typ" name="typ" defaultValue={type ?? ''} className={inputStyles}>
              <option value="">Vyberte typ</option>
              {PROPERTY_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select></div>
          <div><label htmlFor="transakcia" className="mb-1.5 block text-base font-medium">Transakcia</label>
            <select id="transakcia" name="transakcia" defaultValue={tx} className={inputStyles}>
              {TRANSACTIONS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select></div>
          <Button type="submit" variant="secondary">Zobraziť</Button>
        </form>
        {type && (
          docs.length === 0 ? <p className="mt-3 text-muted">Pre {propertyTypeLabel(type).toLowerCase()}, {transactionLabel(tx).toLowerCase()} zatiaľ nie sú pravidlá dokumentov.</p> : (
            <div className="mt-4 space-y-4">
              <p className="text-muted">{propertyTypeLabel(type)}, {transactionLabel(tx).toLowerCase()}.</p>
              {must.length > 0 && <div><h3 className="font-semibold text-danger">Povinné ({must.length})</h3><ul className="mt-1 space-y-1">{must.map(row)}</ul></div>}
              {advised.length > 0 && <div><h3 className="font-semibold">Odporúčané ({advised.length})</h3><ul className="mt-1 space-y-1">{advised.map(row)}</ul></div>}
            </div>
          )
        )}
      </section>

      {(data ?? []).length === 0 ? <Empty>Knižnica šablón je zatiaľ prázdna.</Empty> : <TemplateLibrary rows={(data ?? []) as TemplateRow[]} />}
    </>
  );
}
