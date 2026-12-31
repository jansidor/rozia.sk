import type { Metadata } from 'next';
import Link from '@/components/crm-link';
import { notFound, redirect } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { requireStaff } from '@/lib/crm/session';
import { Flash, PageTitle } from '@/components/crm-ui';
import { Button } from '@/components/ui/button';
import { inputStyles } from '@/components/ui/field';
import { IdPhotoFill } from '@/components/id-photo-fill';
import { ClientTextFill } from '@/components/client-text-fill';
import { clientDisplayName } from '@/lib/crm/clients';
import { anonymizeClient, deleteClient, updateClient } from '@/app/crm/actions';

export const metadata: Metadata = { title: 'Upraviť klienta' };
export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Links { mandates: number; live_mandates: number; documents: number; invoices: number; valuations: number }

export default async function EditClient({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ chyba?: string }> }) {
  const { id } = await params;
  const { chyba } = await searchParams;
  if (!UUID.test(id)) notFound();
  const { supa, me } = await requireStaff('broker', 'admin');
  const { data: c } = await supa
    .from('clients')
    .select('id, full_name, phone, email, address, owner_id, is_company, company_name, anonymized_at, birth_date')
    .eq('id', id).maybeSingle();
  if (!c) notFound();
  const client = c as { id: string; full_name: string; phone: string | null; email: string | null; address: string | null; owner_id: string | null; birth_date: string | null; is_company: boolean | null; company_name: string | null; anonymized_at: string | null };
  if (client.anonymized_at || (me.role !== 'admin' && client.owner_id !== me.id)) redirect(`/crm/klienti/${id}/`);
  const { data: l } = await supa.rpc('client_links', { p_client: id });
  const links = (l ?? { mandates: 0, live_mandates: 0, documents: 0, invoices: 0, valuations: 0 }) as Links;
  const canDelete = links.mandates + links.documents + links.invoices + links.valuations === 0;
  const canAnonymize = !canDelete && links.live_mandates + links.documents + links.invoices === 0;
  const label = 'mb-1.5 block text-base font-medium';

  return (
    <>
      <div className="mb-2"><Link href={`/crm/klienti/${id}/`} className="inline-flex min-h-11 items-center gap-2 font-medium text-green-700 hover:underline"><ArrowLeft aria-hidden className="size-5" /> Späť na klienta</Link></div>
      <PageTitle lead="Zmeny sa zapíšu do záznamu o zmenách. Rozia skontroluje, či telefón alebo e-mail nemá iný klient v kancelárii.">{clientDisplayName(client)}</PageTitle>
      <Flash error={chyba} />

      <form action={updateClient} className="mb-8 max-w-3xl space-y-5 rounded-2xl border border-subtle bg-white p-6 shadow-card">
        <input type="hidden" name="id" value={client.id} />
        <input type="hidden" name="orig_full_name" value={client.full_name} />
        <input type="hidden" name="orig_phone" value={client.phone ?? ''} />
        <input type="hidden" name="orig_email" value={client.email ?? ''} />
        <input type="hidden" name="orig_address" value={client.address ?? ''} />
        <input type="hidden" name="orig_company_name" value={client.company_name ?? ''} />
        <input type="hidden" name="orig_is_company" value={client.is_company ? '1' : ''} />
        <input type="hidden" name="orig_birth_date" value={client.birth_date ?? ''} />
        <IdPhotoFill />
        <ClientTextFill />
        <div><label htmlFor="full_name" className={label}>Meno a priezvisko</label><input id="full_name" name="full_name" required maxLength={200} defaultValue={client.full_name} className={inputStyles} /></div>
        <div className="grid gap-5 sm:grid-cols-2">
          <div><label htmlFor="phone" className={label}>Telefón</label><input id="phone" name="phone" type="tel" maxLength={40} defaultValue={client.phone ?? ''} className={inputStyles} /></div>
          <div><label htmlFor="email" className={label}>E-mail</label><input id="email" name="email" type="email" maxLength={254} defaultValue={client.email ?? ''} className={inputStyles} /></div>
        </div>
        <div><label htmlFor="address" className={label}>Adresa</label><input id="address" name="address" maxLength={300} defaultValue={client.address ?? ''} className={inputStyles} /></div>
        <div><label htmlFor="birth_date" className={label}>Dátum narodenia (nepovinné)</label><input id="birth_date" name="birth_date" type="date" defaultValue={client.birth_date ?? ''} className={`${inputStyles} max-w-xs`} /><span className="mt-1 block text-base text-muted">Slúži len na pripomenutie narodenín na Prehľade. Do dokumentov sa nikdy nedopĺňa samo.</span></div>
        <label className="flex min-h-11 items-center gap-3 font-medium"><input type="checkbox" name="is_company" value="1" defaultChecked={Boolean(client.is_company)} className="h-5 w-5" /> Klient je firma</label>
        <div><label htmlFor="company_name" className={label}>Názov firmy</label><input id="company_name" name="company_name" maxLength={200} defaultValue={client.company_name ?? ''} className={inputStyles} /></div>
        <p className="text-base text-muted">Stačí telefón alebo e-mail.</p>
        <div className="flex flex-wrap justify-end gap-2">
          <Link href={`/crm/klienti/${id}/`} className="inline-flex min-h-11 items-center rounded-xl border-2 border-green-950 bg-white px-4 font-semibold hover:bg-green-50">Zrušiť</Link>
          <Button type="submit">Uložiť zmeny</Button>
        </div>
      </form>

      <section id="odstranit" className="max-w-3xl scroll-mt-24 rounded-2xl border border-subtle bg-white p-6 shadow-card" aria-labelledby="odstranit-nadpis">
        <h2 id="odstranit-nadpis" className="mb-2 text-xl font-semibold">Odstrániť klienta</h2>
        {canDelete ? (
          <form action={deleteClient} className="space-y-3">
            <input type="hidden" name="id" value={client.id} />
            <p>Klient nemá žiadny nábor, dokument, faktúru ani ocenenie. Zmaže sa s jeho poznámkami, kritériami, dopytmi a úlohami. Nedá sa to vrátiť.</p>
            <label className="flex min-h-11 items-center gap-3 font-medium"><input type="checkbox" name="confirm" value="1" required className="h-5 w-5" /> Naozaj chcem klienta zmazať</label>
            <Button type="submit" variant="secondary">Zmazať klienta</Button>
          </form>
        ) : canAnonymize ? (
          <form action={anonymizeClient} className="space-y-3">
            <input type="hidden" name="id" value={client.id} />
            <p>Klienta nemožno zmazať, lebo má ocenenia z kalkulačky. Môžete ho anonymizovať: meno, kontakt, adresa a poznámky sa nevratne zmažú, ocenenia ostanú len ako štatistika.</p>
            <label className="flex min-h-11 items-center gap-3 font-medium"><input type="checkbox" name="confirm" value="1" required className="h-5 w-5" /> Naozaj chcem klienta anonymizovať</label>
            <Button type="submit" variant="secondary">Anonymizovať klienta</Button>
          </form>
        ) : (
          <p>Klienta nemožno zmazať ani anonymizovať, lebo má nábor, dokument alebo faktúru. Tieto údaje musíme uchovávať. Po lehote archívu sa anonymizujú automaticky (24 mesiacov po nedohode o spolupráci). Ak klient žiada skoršie vymazanie, napíšte správcovi.</p>
        )}
      </section>
    </>
  );
}
