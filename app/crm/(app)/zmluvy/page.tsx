import type { Metadata } from 'next';
import Link from '@/components/crm-link';
import { requireStaff } from '@/lib/crm/session';
import { Empty, PageTitle, STATUS_SK } from '@/components/crm-ui';
import { ButtonLink } from '@/components/ui/button';
import { FilePlus2 } from 'lucide-react';

export const metadata: Metadata = { title: 'Zmluvy a dokumenty' };
export const dynamic = 'force-dynamic';

interface Row { client: { full_name: string } | { full_name: string }[] | null; id: string; title: string; transaction: string; property_type: string | null; status: string }

/** Vstup z menu: najprv sa vyberie nábor, potom sa otvorí zoznam zmlúv a dokumentov s tlačidlom Vytvoriť. */
export default async function ContractsPicker() {
  const { supa } = await requireStaff('broker', 'admin');
  const { data } = await supa.from('mandates').select('id, title, transaction, property_type, status, client:clients(full_name)').eq('status', 'aktivny').is('anonymized_at', null).order('created_at', { ascending: false }).limit(200);
  const rows = (data ?? []) as Row[];
  return (
    <div className="pb-24">
      <PageTitle lead="Vyberte nábor, ku ktorému chcete vytvoriť zmluvu alebo dokument. Rozia ho vyplní z klienta, náboru a listu vlastníctva.">Zmluvy a dokumenty</PageTitle>
      {rows.length === 0 ? (
        <Empty>Zatiaľ nemáte aktívny nábor. Zmluvy sa vytvárajú z náboru.</Empty>
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-subtle bg-white p-4 shadow-card">
              <div className="min-w-0">
                <Link href={`/crm/nabory/${r.id}/`} className="text-lg font-semibold underline-offset-4 hover:underline">{r.title}</Link>
                <span className="block text-muted">{(Array.isArray(r.client) ? r.client[0] : r.client)?.full_name ?? 'Klient neuvedený'} · {r.transaction === 'prenajom' ? 'Prenájom' : 'Predaj'} · {STATUS_SK[r.status] ?? r.status}</span>
              </div>
              <ButtonLink href={`/crm/nabory/${r.id}/zmluvy/`}><FilePlus2 aria-hidden className="size-5" /> Zmluvy a dokumenty</ButtonLink>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
