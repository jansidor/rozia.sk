import type { Metadata } from 'next';
import Link from '@/components/crm-link';
import { requireStaff } from '@/lib/crm/session';
import { Empty, Flash, PageTitle, dateTime } from '@/components/crm-ui';
import { propertyTypeLabel, transactionLabel } from '@/lib/crm/mandate';
import { CONTRACT_KIND_LABEL, LEGAL_STATUS_LABEL, type ContractKind, type LegalStatus } from '@/lib/crm/legal';

export const metadata: Metadata = { title: 'Žiadosti o zmluvy' };
export const dynamic = 'force-dynamic';

interface Row {
  request_id: string; mandate_id: string; title: string; address: string | null; property_type: string | null; transaction: string;
  contract_kind: ContractKind; status: LegalStatus; broker_name: string | null; created_at: string; updated_at: string; file_count: number;
}

export default async function LegalInbox({ searchParams }: { searchParams: Promise<{ chyba?: string }> }) {
  const sp = await searchParams;
  const { supa } = await requireStaff('lawyer', 'admin');
  const { data, error } = await supa.rpc('legal_inbox');
  const rows = (data ?? []) as Row[];
  const open = rows.filter((r) => r.status === 'odoslane' || r.status === 'prevzate');
  const rest = rows.filter((r) => !open.includes(r));
  const list = (items: Row[]) => (
    <ul className="space-y-3">
      {items.map((r) => (
        <li key={r.request_id}>
          <Link href={`/crm/pravnik/${r.request_id}/`} className="block rounded-2xl border border-subtle bg-white p-4 shadow-card hover:border-green-700">
            <span className="block text-lg font-semibold">{r.title}</span>
            <span className="block text-muted">
              {CONTRACT_KIND_LABEL[r.contract_kind] ?? r.contract_kind} · {propertyTypeLabel(r.property_type)}, {transactionLabel(r.transaction).toLowerCase()}{r.address ? ` · ${r.address}` : ''}
            </span>
            <span className="mt-1 block text-base">
              <strong className={r.status === 'odoslane' ? 'text-danger' : ''}>{LEGAL_STATUS_LABEL[r.status]}</strong>
              <span className="text-muted"> · maklér {r.broker_name ?? '–'} · {r.file_count} dokumentov · {dateTime(r.updated_at)}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
  return (
    <>
      <PageTitle lead="Nábory, ktoré vám maklér odoslal na vypracovanie zmluvy. Vidíte len ich dokumentáciu, nič iné z CRM.">Žiadosti o zmluvy</PageTitle>
      <Flash error={sp.chyba ?? (error ? 'Žiadosti sa nepodarilo načítať.' : undefined)} />
      <h2 className="mb-3 text-lg font-semibold">Otvorené</h2>
      {open.length === 0 ? <Empty>Žiadne otvorené žiadosti.</Empty> : list(open)}
      {rest.length > 0 && (<><h2 className="mb-3 mt-8 text-lg font-semibold">Vrátené a vypracované</h2>{list(rest)}</>)}
    </>
  );
}
