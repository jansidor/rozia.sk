import type { Metadata } from 'next';
import Link from '@/components/crm-link';
import { ArrowLeft, CirclePlus, Plus } from 'lucide-react';
import { FormDraft } from '@/components/form-draft';
import { requireStaff } from '@/lib/crm/session';
import { Flash, PageTitle } from '@/components/crm-ui';
import { Button } from '@/components/ui/button';
import { inputStyles } from '@/components/ui/field';
import { PROPERTY_TYPES } from '@/lib/crm/mandate';
import { clientDisplayName } from '@/lib/crm/clients';
import { saveClientWish } from '@/app/crm/actions';

export const metadata: Metadata = { title: 'Pridať dopyt' };
export const dynamic = 'force-dynamic';

export default async function NewInquiry({ searchParams }: { searchParams: Promise<{ chyba?: string; klient?: string }> }) {
  const sp = await searchParams;
  const { supa, me } = await requireStaff('broker', 'admin');
  const { data } = await supa
    .from('clients')
    .select('id, full_name, is_company, company_name')
    .is('anonymized_at', null)
    .eq('is_placeholder', false)
    .order('full_name', { ascending: true })
    .limit(1000);
  const clients = (data ?? []) as { id: string; full_name: string; is_company: boolean | null; company_name: string | null }[];
  const label = 'mb-1.5 block text-base font-medium';
  const hint = 'mt-1 block text-base text-muted';

  return (
    <>
      <div className="mb-2"><Link href="/crm/dopyty/" className="inline-flex min-h-11 items-center gap-2 font-medium text-green-700 hover:underline"><ArrowLeft aria-hidden className="size-5" /> Späť na dopyty</Link></div>
      <PageTitle>Pridať dopyt</PageTitle>
      <Flash error={sp.chyba} />
      <form action={saveClientWish} className="max-w-3xl space-y-5 rounded-2xl border border-subtle bg-white p-6 shadow-card">
        <input type="hidden" name="from" value="dopyty" />
        <FormDraft userId={me.id} formId="dopyt-novy" />
        <div>
          <label htmlFor="id" className={label}>Klient</label>
          <select id="id" name="id" required defaultValue={sp.klient ?? ''} className={inputStyles}>
            <option value="" disabled>Zvoliť klienta</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{clientDisplayName(c)}</option>)}
          </select>
          <p className="mt-2 text-right"><Link href="/crm/klienti/novy/" className="inline-flex min-h-11 items-center gap-2 font-medium text-green-700 hover:underline"><CirclePlus aria-hidden className="size-5" /> Pridať nového klienta</Link></p>
        </div>
        <div>
          <label htmlFor="localities" className={label}>Lokalita</label>
          <input id="localities" name="localities" maxLength={400} placeholder="Vyhľadať lokalitu alebo začať písať" className={inputStyles} />
          <span className={hint}>Obce oddeľte čiarkou, najviac 5.</span>
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label htmlFor="type" className={label}>Typ nehnuteľnosti</label>
            <select id="type" name="type" defaultValue="" className={inputStyles}>
              <option value="">Akýkoľvek typ</option>
              {PROPERTY_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="transaction" className={label}>Transakcia</label>
            <select id="transaction" name="transaction" defaultValue="predaj" className={inputStyles}><option value="predaj">Kúpa</option><option value="prenajom">Prenájom</option></select>
          </div>
        </div>
        <div className="flex justify-end">
          <Button type="submit"><Plus aria-hidden className="size-5" /> Pridať dopyt</Button>
        </div>
      </form>
    </>
  );
}
