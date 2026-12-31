import type { Metadata } from 'next';
import Link from '@/components/crm-link';
import { ArrowLeft, Plus } from 'lucide-react';
import { requireStaff } from '@/lib/crm/session';
import { Flash, PageTitle } from '@/components/crm-ui';
import { Button } from '@/components/ui/button';
import { inputStyles } from '@/components/ui/field';
import { FormDraft } from '@/components/form-draft';
import { IdPhotoFill } from '@/components/id-photo-fill';
import { ClientTextFill } from '@/components/client-text-fill';
import { createClient } from '@/app/crm/actions';

export const metadata: Metadata = { title: 'Pridať klienta' };
export const dynamic = 'force-dynamic';

export default async function NewClient({ searchParams }: { searchParams: Promise<{ chyba?: string; nabor?: string; meno?: string; vrat?: string }> }) {
  const sp = await searchParams;
  const { me } = await requireStaff('broker', 'admin');
  const nabor = /^[0-9a-f-]{36}$/i.test(sp.nabor ?? '') ? sp.nabor : undefined;
  const toClient = nabor === undefined && sp.vrat === 'klient';
  const toDetail = nabor !== undefined && sp.vrat === 'detail';
  const label = 'mb-1.5 block text-base font-medium';
  return (
    <>
      <div className="mb-2"><Link href={nabor ? (toDetail ? `/crm/nabory/${nabor}/` : '/crm/nabory/bez-majitela/') : toClient ? '/crm/klienti/' : '/crm/dopyty/novy/'} className="inline-flex min-h-11 items-center gap-2 font-medium text-green-700 hover:underline"><ArrowLeft aria-hidden className="size-5" /> {nabor ? (toDetail ? 'Späť na nehnuteľnosť' : 'Späť na nehnuteľnosti bez majiteľa') : toClient ? 'Späť na klientov' : 'Späť na pridanie dopytu'}</Link></div>
      <PageTitle lead={nabor ? 'Po uložení bude klient majiteľom nehnuteľnosti a vrátite sa ' + (toDetail ? 'k nej.' : 'na zoznam.') : toClient ? 'Po uložení sa otvorí karta klienta. Viac klientov naraz pridáte importom z CSV.' : 'Po uložení sa vrátite k dopytu s vybraným klientom. Viac klientov naraz pridáte importom z CSV.'}>Pridať klienta</PageTitle>
      <Flash error={sp.chyba} />
      <form action={createClient} className="max-w-3xl space-y-5 rounded-2xl border border-subtle bg-white p-6 shadow-card">
        <FormDraft userId={me.id} formId="klient-novy" />
        {nabor && <input type="hidden" name="nabor" value={nabor} />}
        {toDetail && <input type="hidden" name="vrat" value="detail" />}
        {toClient && <input type="hidden" name="vrat" value="klient" />}
        <IdPhotoFill />
        <ClientTextFill />
        <div><label htmlFor="full_name" className={label}>Meno a priezvisko</label><input id="full_name" name="full_name" required maxLength={200} defaultValue={sp.meno?.slice(0, 200)} autoComplete="off" className={inputStyles} /></div>
        <div><label htmlFor="address" className={label}>Adresa (nepovinné)</label><input id="address" name="address" maxLength={300} autoComplete="off" className={inputStyles} /></div>
        <div className="grid gap-5 sm:grid-cols-2">
          <div><label htmlFor="phone" className={label}>Telefón</label><input id="phone" name="phone" type="tel" maxLength={40} autoComplete="off" className={inputStyles} /></div>
          <div><label htmlFor="email" className={label}>E-mail</label><input id="email" name="email" type="email" maxLength={254} autoComplete="off" className={inputStyles} /></div>
        </div>
        <p className="text-base text-muted">Stačí telefón alebo e-mail. Rozia skontroluje, či klient v kancelárii už nie je.</p>
        <div className="flex justify-end"><Button type="submit"><Plus aria-hidden className="size-5" /> Pridať klienta</Button></div>
      </form>
    </>
  );
}
