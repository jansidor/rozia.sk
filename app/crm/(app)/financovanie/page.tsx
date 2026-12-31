import type { Metadata } from 'next';
import Link from '@/components/crm-link';
import { requireStaff } from '@/lib/crm/session';
import { Empty, FINANCING_SK, PageTitle, STATUS_SK, dateTime } from '@/components/crm-ui';

export const metadata: Metadata = { title: 'Financovanie' };

interface Row {
  id: string; title: string; status: string; financing_status: string; created_at: string; property_type: string | null;
  financing_wanted?: boolean;
  branch: { name: string } | { name: string }[] | null;
}

export default async function FinancingList({ searchParams }: { searchParams: Promise<{ stav?: string; cez?: string; chyba?: string }> }) {
  const { stav, cez } = await searchParams;
  const onlyWanted = cez === 'nas';
  const { supa } = await requireStaff('finance', 'admin');
  const BASE = 'id, title, status, financing_status, created_at, property_type, branch:branches(name)';
  const load = (withWanted: boolean) => {
    let q = supa
      .from('mandates')
      .select(withWanted ? `${BASE}, financing_wanted` : BASE)
      .order('created_at', { ascending: false })
      .limit(200);
    if (stav && Object.hasOwn(FINANCING_SK, stav)) q = q.eq('financing_status', stav);
    if (withWanted && onlyWanted) q = q.eq('financing_wanted', true);
    return q;
  };
  // Príznak „chce financovanie cez nás“ je z migrácie 0019; kým nebeží, zoznam funguje ďalej bez zvýraznenia.
  let { data, error } = await load(true);
  const wantedReady = !error;
  if (error) ({ data, error } = await load(false));
  const rows = (data ?? []) as unknown as Row[];
  const chip = (active: boolean) => `min-h-11 content-center rounded-xl border px-4 text-base font-medium ${active ? 'border-green-950 bg-green-950 text-white' : 'border-control bg-white'}`;

  return (
    <>
      <PageTitle lead="Všetky začaté nábory zo všetkých pobočiek. Zelené sú tie, kde klient chce financovanie cez nás. Otvorte nábor, uvidíte kontakt klienta a nastavíte stav financovania.">Financovanie</PageTitle>
      {wantedReady && (
        <nav aria-label="Filter financovania cez nás" className="mb-3 flex flex-wrap gap-2">
          <Link href={stav ? `/crm/financovanie/?stav=${stav}` : '/crm/financovanie/'} className={chip(!onlyWanted)}>Všetky nábory</Link>
          <Link href={`/crm/financovanie/?${new URLSearchParams({ ...(stav ? { stav } : {}), cez: 'nas' }).toString()}`} className={chip(onlyWanted)}>Chcú financovanie cez nás</Link>
        </nav>
      )}
      <nav aria-label="Filter stavu" className="mb-4 flex flex-wrap gap-2">
        <Link href={onlyWanted ? '/crm/financovanie/?cez=nas' : '/crm/financovanie/'} className={chip(!stav)}>Všetky stavy</Link>
        {Object.entries(FINANCING_SK).map(([key, label]) => (
          <Link key={key} href={`/crm/financovanie/?${new URLSearchParams({ stav: key, ...(onlyWanted ? { cez: 'nas' } : {}) }).toString()}`} className={chip(stav === key)}>{label}</Link>
        ))}
      </nav>
      {error && <p role="alert" className="mb-4 text-danger">Nábory sa nepodarilo načítať.</p>}
      {rows.length === 0 ? (
        <Empty>Žiadne nábory v tomto stave.</Empty>
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => {
            const b = Array.isArray(r.branch) ? r.branch[0] : r.branch;
            const wanted = r.financing_wanted === true;
            return (
              <li key={r.id}>
                <Link href={`/crm/financovanie/${r.id}/`} className={`block rounded-2xl border p-4 shadow-card hover:border-green-700 ${wanted ? 'border-l-8 border-green-700 bg-green-50' : 'border-subtle bg-white'}`}>
                  {wanted && <span className="mb-1 inline-block rounded-full bg-green-950 px-3 py-0.5 text-base font-semibold text-white">Chce financovanie cez nás</span>}
                  <span className="block text-lg font-semibold">{r.title}</span>
                  <span className="block text-muted">{b?.name ?? 'bez pobočky'} · {STATUS_SK[r.status] ?? r.status} · {dateTime(r.created_at)}</span>
                  <span className="mt-1 block text-base font-medium">Financovanie: {FINANCING_SK[r.financing_status] ?? r.financing_status}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
