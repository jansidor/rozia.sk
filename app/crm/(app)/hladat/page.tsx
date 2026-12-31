import type { Metadata } from 'next';
import { fetchAll } from '@/lib/crm/fetch-all';
import Link from '@/components/crm-link';
import { requireStaff } from '@/lib/crm/session';
import { PageTitle } from '@/components/crm-ui';
import { cleanSearch } from '@/lib/crm/listing';
import { clientDisplayName } from '@/lib/crm/clients';
import { normPlace } from '@/lib/crm/wishes';

export const metadata: Metadata = { title: 'Hľadať' };
export const dynamic = 'force-dynamic';

interface ClientHit { id: string; full_name: string; phone: string | null; email: string | null; is_company: boolean | null; company_name: string | null }
interface MandateHit { id: string; title: string; address: string | null; status: string }

/** Rýchle hľadanie naprieč klientmi a náborami. Prístup rieši databáza (RLS), maklér vidí len svoje. */
export default async function Search({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { supa } = await requireStaff('broker', 'admin');
  const q = cleanSearch((await searchParams).q);
  // Hľadanie bez diakritiky a bez ohľadu na veľkosť písmen: databáza vráti všetko, čo maklér smie vidieť (RLS), porovnáva sa v aplikácii.
  const needle = normPlace(q);
  const digits = q.replace(/\D/g, '');
  const has = (...v: (string | null | undefined)[]) => v.some((x) => x && normPlace(x).includes(needle));
  const [clients, mandates] = q.length >= 2
    ? await Promise.all([
        fetchAll(() => supa.from('clients').select('id, full_name, phone, email, is_company, company_name').is('anonymized_at', null).eq('is_placeholder', false).order('full_name').order('id')),
        fetchAll(() => supa.from('mandates').select('id, title, address, status, lv_no').order('updated_at', { ascending: false }).order('id')),
      ])
    : [null, null];
  const cl = ((clients?.data ?? []) as unknown as ClientHit[])
    .filter((c) => has(c.full_name, c.email, c.company_name) || (digits.length >= 3 && (c.phone ?? '').replace(/\D/g, '').includes(digits))).slice(0, 10);
  const md = ((mandates?.data ?? []) as unknown as (MandateHit & { lv_no: string | null })[])
    .filter((m) => has(m.title, m.address, m.lv_no)).slice(0, 10);
  const row = 'flex min-h-11 items-center justify-between gap-3 py-2 hover:text-green-800';
  return (
    <>
      <PageTitle lead="Klienti a nehnuteľnosti podľa mena, telefónu, e-mailu, názvu, adresy alebo čísla LV.">Hľadať</PageTitle>
      <form action="/crm/hladat/" method="get" role="search" className="mb-6 flex gap-2">
        <label htmlFor="hladat-q" className="sr-only">Hľadaný výraz</label>
        <input id="hladat-q" name="q" defaultValue={q} autoFocus className="min-h-11 w-full rounded-lg border border-subtle bg-white px-3 text-base" placeholder="Meno, telefón, adresa…" />
        <button type="submit" className="min-h-11 rounded-lg bg-green-950 px-4 font-semibold text-white">Hľadať</button>
      </form>
      {q.length < 2 ? (
        <p className="text-muted">Zadajte aspoň dva znaky.</p>
      ) : cl.length === 0 && md.length === 0 ? (
        <p className="text-muted">Nič sa nenašlo.</p>
      ) : (
        <div className="space-y-6">
          {cl.length > 0 && (
            <section aria-labelledby="h-klienti" className="rounded-2xl border border-subtle bg-white p-5 shadow-card">
              <h2 id="h-klienti" className="text-xl font-semibold">Klienti</h2>
              <ul className="mt-3 divide-y divide-subtle">
                {cl.map((c) => (
                  <li key={c.id}><Link href={`/crm/klienti/${c.id}/`} className={row}>
                    <span>{clientDisplayName(c as Parameters<typeof clientDisplayName>[0])}</span>
                    <span className="shrink-0 text-muted">{c.phone ?? c.email ?? ''}</span>
                  </Link></li>
                ))}
              </ul>
            </section>
          )}
          {md.length > 0 && (
            <section aria-labelledby="h-nabory" className="rounded-2xl border border-subtle bg-white p-5 shadow-card">
              <h2 id="h-nabory" className="text-xl font-semibold">Nehnuteľnosti</h2>
              <ul className="mt-3 divide-y divide-subtle">
                {md.map((m) => (
                  <li key={m.id}><Link href={`/crm/nabory/${m.id}/`} className={row}>
                    <span>{m.title}</span>
                    <span className="shrink-0 text-muted">{m.address ?? ''}</span>
                  </Link></li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </>
  );
}
