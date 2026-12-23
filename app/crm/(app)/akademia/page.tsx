import type { Metadata } from 'next';
import { requireStaff } from '@/lib/crm/session';
import { PageTitle } from '@/components/crm-ui';
import { academyUrl } from '@/lib/crm/academy';

export const metadata: Metadata = { title: 'NB Akadémia' };
export const dynamic = 'force-dynamic';

export default async function Academy() {
  await requireStaff();
  const url = academyUrl();
  return (
    <>
      <PageTitle lead="Vzdelávanie maklérov NajBývania.">NB Akadémia</PageTitle>
      {url ? (
        <>
          <iframe
            src={url}
            title="NB Akadémia"
            className="h-[75dvh] w-full rounded-xl border border-subtle bg-white"
            referrerPolicy="strict-origin"
            allow="fullscreen"
          />
          <p className="mt-3 text-base">
            Nezobrazuje sa? <a className="text-green-700 underline underline-offset-4" href={url} target="_blank" rel="noopener noreferrer">Otvoriť Akadémiu v novej karte</a>.
          </p>
        </>
      ) : (
        <p className="rounded-xl border border-subtle bg-white p-4 text-base">Adresa Akadémie ešte nie je nastavená. Správca ju doplní v nastaveniach nasadenia.</p>
      )}
    </>
  );
}
