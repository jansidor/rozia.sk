import { FilePlus2 } from 'lucide-react';
import { ContractForm } from '@/components/contract-form';
import { ExtraDocsForm, HandoverForm, LeaseForm, PurchaseForm, ReservationForm } from '@/components/document-forms';
import { ContractFiller, type FillerRow } from '@/components/contract-filler';
import { GEN_GROUPS, type GenDoc } from '@/lib/crm/doc-generator';
import { isDocKey } from '@/lib/crm/doc-fields';

/** Jeden zoznam zmlúv a dokumentov náboru: pri každom štítok (návrh / šablóna firmy) a tlačidlo Vytvoriť, ktoré rozbalí možnosti a sťahovanie Wordu. */
export function ContractList({ id, docs, ready, transaction, today, price, fill, sellers, auto }: {
  id: string; docs: GenDoc[]; ready: Record<string, string>; transaction: string; today: string; price: number | null;
  fill: Record<string, FillerRow[]>; sellers: number; auto: { label: string; value: string; source: string }[];
}) {
  const form = (d: GenDoc) => {
    const rows = fill[d.id];
    if (rows && isDocKey(d.id)) return <ContractFiller id={id} doc={d.id} rows={rows} sellers={sellers} auto={auto} today={today} voiceTitle={d.title} />;
    switch (d.id) {
      case 'zmluva': return <ContractForm bare id={id} transaction={transaction} today={today} />;
      case 'rezervacia': return <ReservationForm bare id={id} today={today} />;
      case 'kupna': return <PurchaseForm bare id={id} today={today} price={price} />;
      case 'najom': return <LeaseForm bare id={id} today={today} rent={price} />;
      case 'protokol': return <HandoverForm bare id={id} today={today} />;
      default: return <ExtraDocsForm bare only={d.id} id={id} today={today} />;
    }
  };
  return (
    <ul className="mb-6 space-y-3" aria-label="Zmluvy a dokumenty">
      {docs.map((d) => (
        <li key={d.id} className="rounded-2xl border border-subtle bg-white shadow-card">
          <details className="group">
            <summary className="flex min-h-14 cursor-pointer list-none flex-wrap items-center gap-x-4 gap-y-2 p-4 [&::-webkit-details-marker]:hidden">
              <span className="min-w-0 flex-1 basis-60">
                <span className="block text-lg font-semibold">{d.title}</span>
                <span className="block text-base text-muted">{GEN_GROUPS[d.group]}{ready[d.id] ? `. ${ready[d.id]}` : ''}</span>
              </span>
              <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-base font-semibold ring-1 ring-inset ${d.draft ? 'bg-warning-bg text-green-950 ring-warning' : 'bg-green-50 text-green-950 ring-subtle'}`}>{d.draft ? 'Návrh' : 'Šablóna firmy'}</span>
              <span className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-green-950 px-5 font-semibold text-white group-hover:bg-green-900">
                <FilePlus2 aria-hidden className="size-5" /> Vytvoriť
              </span>
            </summary>
            <div className="border-t border-subtle px-4 pb-4">{form(d)}</div>
          </details>
        </li>
      ))}
    </ul>
  );
}
