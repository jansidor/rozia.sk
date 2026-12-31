import type { Metadata } from 'next';
import Link from '@/components/crm-link';
import { requireStaff } from '@/lib/crm/session';
import { PageTitle } from '@/components/crm-ui';
import { ClientImport } from '@/components/client-import';

export const metadata: Metadata = { title: 'Import klientov' };
export const dynamic = 'force-dynamic';

export default async function ImportClients() {
  await requireStaff('broker', 'admin');
  return (
    <>
      <PageTitle lead="Nahrajte svojich klientov z tabuľky. Rozia označí duplicity a pridá len nových.">Import klientov</PageTitle>
      <ClientImport />
      <p className="mt-6"><Link href="/crm/klienti/" className="text-green-700 underline">Späť na klientov</Link></p>
    </>
  );
}
