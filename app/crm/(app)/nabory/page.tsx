import type { Metadata } from 'next';
import Link from 'next/link';
import { requireStaff } from '@/lib/crm/session';
import { Empty, FINANCING_SK, Flash, PageTitle, STATUS_SK, dateTime } from '@/components/crm-ui';
import { ButtonLink } from '@/components/ui/button';
import { propertyTypeLabel, transactionLabel } from '@/lib/crm/mandate';

export const metadata: Metadata = { title: 'Nábory' };

interface Row {
  id: string; title: string; status: string; property_type: string | null; transaction: string; financing_status: string; created_at: string; address: string | null;
  client: { full_name: string } | { full_name: string }[] | null;
}

export default async function Mandates({ searchParams }: { searchParams: Promise<{ ok?: string; chyba?: string }> }) {
  const { ok, chyba } = await searchParams;
  const { supa, me } = await requireStaff('broker', 'admin');
  const { data, error } = await supa
    .from('mandates')
    .select('id, title, status, property_type, transaction, financing_status, created_at, address, client:clients(full_name)')
    .order('created_at', { ascending: false })
    .limit(100);
  const rows = (data ?? []) as unknown as Row[];

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageTitle lead={me.role === 'broker' ? 'Vaše nábory.' : 'Všetky nábory.'}>{me.role === 'broker' ? 'Moje nábory' : 'Nábory'}</PageTitle>
        <ButtonLink href="/crm/nabory/novy/">+ Nový nábor</ButtonLink>
      </div>
      <Flash ok={ok} error={chyba ?? (error ? 'Nábory sa nepodarilo načítať.' : undefined)} />
      {rows.length === 0 ? (
        <Empty>Zatiaľ žiadne nábory. Vytvorte nový tlačidlom Nový nábor alebo z prideleného ocenenia.</Empty>
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => {
            const c = Array.isArray(r.client) ? r.client[0] : r.client;
            return (
              <li key={r.id} className="rounded-2xl border border-subtle bg-white p-4 shadow-card">
                <p className="text-lg font-semibold"><Link className="hover:underline" href={`/crm/nabory/${r.id}/`}>{r.title}</Link></p>
                <p className="text-muted">{c?.full_name ?? 'klient'}{r.address ? ` · ${r.address}` : ''} · {dateTime(r.created_at)}</p>
                <p className="mt-1 text-sm">{propertyTypeLabel(r.property_type)} · {transactionLabel(r.transaction)} · <span className="font-medium">{STATUS_SK[r.status] ?? r.status}</span> · financovanie: {FINANCING_SK[r.financing_status] ?? r.financing_status}</p>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
