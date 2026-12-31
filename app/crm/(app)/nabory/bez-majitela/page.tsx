import type { Metadata } from 'next';
import { fetchAll } from '@/lib/crm/fetch-all';
import { Fragment } from 'react';
import Link from '@/components/crm-link';
import { ArrowLeft, CirclePlus } from 'lucide-react';
import { requireStaff } from '@/lib/crm/session';
import { Flash, PageTitle } from '@/components/crm-ui';
import { Button } from '@/components/ui/button';
import { caseLabel } from '@/lib/crm/case';
import { countByBroker, splitUnowned, suggestOwners, type UnownedMandate } from '@/lib/crm/unowned';
import { setMandateClient } from '@/app/crm/actions';

export const metadata: Metadata = { title: 'Nehnuteľnosti bez majiteľa' };
export const dynamic = 'force-dynamic';

type Client = { id: string; full_name: string; owner_id: string | null };

export default async function WithoutOwner({ searchParams }: { searchParams: Promise<{ ok?: string; chyba?: string; makler?: string }> }) {
  const sp = await searchParams;
  const { supa, me } = await requireStaff('broker', 'admin');
  const isAdmin = me.role === 'admin';

  // Nábory so zástupným majiteľom; RLS ukáže makléra len jeho nábory.
  const { data, error } = await supa
    .from('mandates')
    .select('id, title, address, status, broker_id, case_no, client:clients!inner(is_placeholder)')
    .eq('client.is_placeholder', true)
    .is('anonymized_at', null)
    .order('case_no', { ascending: true })
    .limit(1000);
  const all = ((data ?? []) as unknown as UnownedMandate[]);
  const perBroker = isAdmin ? countByBroker(all) : [];
  const filtered = isAdmin && sp.makler ? all.filter((r) => r.broker_id === sp.makler) : all;
  const { active, other } = splitUnowned(filtered);

  const ids = active.map((r) => r.id);
  const [{ data: clientData }, { data: ownerData }, { data: staffData }] = await Promise.all([
    fetchAll(() => supa.from('clients').select('id, full_name, owner_id').is('anonymized_at', null).eq('is_placeholder', false).order('full_name').order('id')),
    ids.length ? supa.from('mandate_owners').select('mandate_id, full_name').in('mandate_id', ids) : Promise.resolve({ data: [] }),
    isAdmin ? supa.from('staff').select('id, full_name').limit(500) : Promise.resolve({ data: null }),
  ]);
  const clients = (clientData ?? []) as Client[];
  const staff = new Map(((staffData ?? []) as { id: string; full_name: string }[]).map((s) => [s.id, s.full_name]));
  const lvNames = new Map<string, string[]>();
  for (const o of (ownerData ?? []) as { mandate_id: string; full_name: string }[]) lvNames.set(o.mandate_id, [...(lvNames.get(o.mandate_id) ?? []), o.full_name]);
  const clientsOf = (brokerId: string) => clients.filter((c) => c.owner_id === brokerId);

  return (
    <>
      <div className="mb-2"><Link href="/crm/nabory/" className="inline-flex min-h-11 items-center gap-2 font-medium text-green-700 hover:underline"><ArrowLeft aria-hidden className="size-5" /> Späť na nehnuteľnosti</Link></div>
      <PageTitle lead="Tieto nehnuteľnosti sme preniesli zo starého CRM bez majiteľa. Pri každej vyberte klienta, inak sa k nej nedá vytvoriť zmluva ani dokument.">Nehnuteľnosti bez majiteľa</PageTitle>
      <Flash ok={sp.ok} error={sp.chyba ?? (error ? 'Nehnuteľnosti sa nepodarilo načítať.' : undefined)} />

      {isAdmin && perBroker.length > 0 && (
        <section aria-labelledby="podla-maklera" className="mb-4 rounded-2xl border border-subtle bg-white p-4 shadow-card">
          <h2 id="podla-maklera" className="text-lg font-semibold">Podľa makléra</h2>
          <ul className="mt-2 flex flex-wrap gap-2">
            <li><Link href="/crm/nabory/bez-majitela/" className={`inline-flex min-h-11 items-center rounded-xl border px-3 font-medium ${!sp.makler ? 'border-green-950 bg-green-50' : 'border-control bg-white hover:bg-green-50'}`}>Všetci ({all.filter((r) => r.status === 'aktivny').length})</Link></li>
            {perBroker.map((b) => (
              <li key={b.broker_id}><Link href={`/crm/nabory/bez-majitela/?makler=${b.broker_id}`} className={`inline-flex min-h-11 items-center rounded-xl border px-3 font-medium ${sp.makler === b.broker_id ? 'border-green-950 bg-green-50' : 'border-control bg-white hover:bg-green-50'}`}>{staff.get(b.broker_id) ?? 'Maklér'} ({b.count})</Link></li>
            ))}
          </ul>
        </section>
      )}

      {active.length === 0 ? (
        <p className="rounded-2xl border border-subtle bg-white p-5 text-muted shadow-card">Všetky aktívne nehnuteľnosti majú majiteľa. Nič ďalšie netreba doplniť.</p>
      ) : (
        <>
          <p className="mb-3 text-muted">Zostáva doplniť {active.length} {active.length === 1 ? 'nehnuteľnosť' : active.length < 5 ? 'nehnuteľnosti' : 'nehnuteľností'}.</p>
          <ul className="space-y-3">
            {active.map((r) => {
              const mine = clientsOf(r.broker_id);
              const sug = suggestOwners(lvNames.get(r.id) ?? [], mine);
              return (
                <li key={r.id} className="rounded-2xl border border-subtle bg-white p-4 shadow-card">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <Link href={`/crm/nabory/${r.id}/?zalozka=strany`} className="text-lg font-semibold underline-offset-4 hover:underline">{r.title}</Link>
                    <span className="text-muted">{caseLabel(r.case_no)}{isAdmin ? ` · ${staff.get(r.broker_id) ?? 'maklér'}` : ''}</span>
                  </div>
                  {r.address && <p className="text-muted">{r.address}</p>}
                  {(sug.match.length > 0 || sug.unmatched.length > 0) && (
                    <p className="mt-2 rounded-xl bg-green-50 p-3 text-base">
                      Podľa nahraného LV je majiteľom: {[...sug.match.map((c) => c.full_name), ...sug.unmatched].join(', ')}. Potvrďte výberom nižšie.
                      {sug.unmatched.map((n) => (
                        <Fragment key={n}> <Link href={`/crm/klienti/novy/?nabor=${r.id}&meno=${encodeURIComponent(n)}`} className="font-semibold text-green-800 underline">Založiť klienta {n}</Link></Fragment>
                      ))}
                    </p>
                  )}
                  <form action={setMandateClient} className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                    <input type="hidden" name="id" value={r.id} />
                    <input type="hidden" name="spat" value="bez-majitela" />
                    <label className="sr-only" htmlFor={`k-${r.id}`}>Klient (majiteľ) pre {r.title}</label>
                    <select id={`k-${r.id}`} name="client" required defaultValue={sug.match.length === 1 ? sug.match[0]!.id : ''} className="min-h-11 w-full rounded-xl border border-subtle bg-white px-3 text-base sm:max-w-md">
                      <option value="">Vyberte klienta…</option>
                      {mine.map((c) => <option key={c.id} value={c.id}>{c.full_name}</option>)}
                    </select>
                    <Button type="submit" variant="secondary">Uložiť majiteľa</Button>
                    <Link href={`/crm/klienti/novy/?nabor=${r.id}`} className="inline-flex min-h-11 items-center gap-2 font-medium text-green-700 hover:underline"><CirclePlus aria-hidden className="size-5" /> Nový klient</Link>
                  </form>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {other.length > 0 && (
        <details className="mt-6 rounded-2xl border border-subtle bg-white p-4 shadow-card">
          <summary className="min-h-11 cursor-pointer py-2 font-semibold">Archivované a predané bez majiteľa ({other.length}) – netreba riešiť</summary>
          <ul className="mt-2 divide-y divide-subtle">
            {other.map((r) => (
              <li key={r.id}><Link href={`/crm/nabory/${r.id}/?zalozka=strany`} className="flex min-h-11 items-center justify-between gap-3 py-2 hover:text-green-800"><span>{r.title}</span><span className="text-muted">{r.status === 'predany' ? 'predaná' : 'archív'}</span></Link></li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
