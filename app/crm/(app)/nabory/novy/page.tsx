import type { Metadata } from 'next';
import Link from 'next/link';
import { requireStaff } from '@/lib/crm/session';
import { Flash, PageTitle } from '@/components/crm-ui';
import { Button } from '@/components/ui/button';
import { inputStyles } from '@/components/ui/field';
import { PROPERTY_TYPES, TRANSACTIONS, isPropertyType, isTransaction } from '@/lib/crm/mandate';
import { createManualMandate } from '../../../actions';

export const metadata: Metadata = { title: 'Nový nábor' };

const tile = 'flex cursor-pointer flex-col gap-1 rounded-2xl border-2 border-subtle bg-white p-4 shadow-card hover:border-green-700 has-[:checked]:border-green-950 has-[:checked]:bg-green-50 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-green-700';

export default async function NewMandate({ searchParams }: { searchParams: Promise<{ chyba?: string; typ?: string; transakcia?: string }> }) {
  const { chyba, typ, transakcia } = await searchParams;
  await requireStaff('broker', 'admin');
  const type = isPropertyType(typ) ? typ : undefined;
  const transaction = isTransaction(transakcia) ? transakcia : 'predaj';

  return (
    <>
      <p className="mb-2"><Link href="/crm/nabory/" className="text-green-700 underline">← Nehnuteľnosti</Link></p>
      <PageTitle lead="Vyberte, čo idete naberať. Podľa toho sa priradia dokumenty a hneď sa otvorí pracovný list.">Nový nábor</PageTitle>
      <Flash error={chyba} />

      <form action={createManualMandate} className="space-y-6">
        <fieldset>
          <legend className="mb-2 text-lg font-semibold">Čo idete naberať?</legend>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {PROPERTY_TYPES.map((t) => (
              <label key={t.value} className={tile}>
                <span className="flex items-center gap-2 text-lg font-semibold">
                  <input type="radio" name="property_type" value={t.value} required defaultChecked={type === t.value} className="size-5 shrink-0 accent-green-950" />
                  {t.label}
                </span>
                <span className="text-muted">{t.hint}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className="mb-2 text-lg font-semibold">Predaj alebo prenájom</legend>
          <div className="flex flex-wrap gap-3">
            {TRANSACTIONS.map((t) => (
              <label key={t.value} className={`${tile} flex-row items-center px-5 py-3`}>
                <input type="radio" name="transaction" value={t.value} defaultChecked={transaction === t.value} className="size-5 shrink-0 accent-green-950" />
                <span className="font-medium">{t.label}</span>
              </label>
            ))}
          </div>
          <p className="mt-2 text-muted">Každý nábor dostane AML dotazník a zmluvu o sprostredkovaní podľa transakcie.</p>
        </fieldset>

        <fieldset className="rounded-2xl border border-subtle bg-white p-4 shadow-card">
          <legend className="px-1 text-lg font-semibold">Klient</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2"><label htmlFor="full_name" className="mb-1.5 block font-medium">Meno a priezvisko</label><input id="full_name" name="full_name" required maxLength={120} autoComplete="off" className={inputStyles} /></div>
            <div><label htmlFor="phone" className="mb-1.5 block font-medium">Telefón</label><input id="phone" name="phone" type="tel" maxLength={40} autoComplete="off" className={inputStyles} /></div>
            <div><label htmlFor="email" className="mb-1.5 block font-medium">E-mail</label><input id="email" name="email" type="email" maxLength={200} autoComplete="off" className={inputStyles} /></div>
            <div className="sm:col-span-2"><label htmlFor="address" className="mb-1.5 block font-medium">Adresa nehnuteľnosti</label><input id="address" name="address" maxLength={300} className={inputStyles} /></div>
          </div>
          <p className="mt-2 text-muted">Ak už máte klienta s rovnakým telefónom alebo e-mailom, nábor sa priradí jemu.</p>
        </fieldset>

        <Button type="submit" size="lg">Vytvoriť nábor a otvoriť pracovný list</Button>
      </form>
    </>
  );
}
