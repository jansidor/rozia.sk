import type { Metadata } from 'next';
import Link from '@/components/crm-link';
import { TONE, STEP_TONES } from '@/lib/crm/tone';
import { Clock } from 'lucide-react';
import { requireStaff } from '@/lib/crm/session';
import { Empty, Flash, PageTitle, eur } from '@/components/crm-ui';
import { buildPipeline, daysInStep, isStale, STALE_DAYS, type PipelineRow } from '@/lib/crm/pipeline';

export const metadata: Metadata = { title: 'Pipeline obchodov' };
export const dynamic = 'force-dynamic';

export default async function Pipeline({ searchParams }: { searchParams: Promise<{ chyba?: string }> }) {
  const sp = await searchParams;
  const { supa, me } = await requireStaff('broker', 'admin');
  const isAdmin = me.role === 'admin';
  const { data, error } = await supa.from('mandates')
    .select('id, title, address, transaction, asking_price, commission_pct, deal_step, deal_step_at, updated_at, broker_id')
    .eq('status', 'aktivny').order('updated_at', { ascending: false }).limit(500);
  const rows = (data ?? []) as PipelineRow[];
  const now = new Date();
  const cols = buildPipeline(rows, now);
  const total = cols.reduce((s, c) => s + c.expected, 0);
  const stale = cols.reduce((s, c) => s + c.stale, 0);

  return (
    <>
      <PageTitle lead={isAdmin ? 'Aktívne obchody kancelárie podľa 7 krokov.' : 'Vaše aktívne obchody podľa 7 krokov.'}>Pipeline obchodov</PageTitle>
      <Flash error={sp.chyba ?? (error ? 'Obchody sa nepodarilo načítať.' : undefined)} />

      <dl className="mb-5 grid gap-3 sm:grid-cols-3">
        <div className="relative overflow-hidden rounded-2xl bg-white p-4 pt-5 shadow-card ring-1 ring-subtle"><span aria-hidden className={`absolute inset-x-0 top-0 h-1.5 ${TONE.sky.bar}`} /><dt className="text-muted">Aktívne obchody</dt><dd className="tabular text-2xl font-semibold">{rows.length}</dd></div>
        <div className="relative overflow-hidden rounded-2xl bg-white p-4 pt-5 shadow-card ring-1 ring-subtle"><span aria-hidden className={`absolute inset-x-0 top-0 h-1.5 ${TONE.emerald.bar}`} /><dt className="text-muted">Očakávaná provízia (odhad)</dt><dd className="tabular text-2xl font-semibold">{eur(total)}</dd></div>
        <div className="relative overflow-hidden rounded-2xl bg-white p-4 pt-5 shadow-card ring-1 ring-subtle"><span aria-hidden className={`absolute inset-x-0 top-0 h-1.5 ${(stale > 0 ? TONE.rose : TONE.slate).bar}`} /><dt className="text-muted">Stoja viac ako {STALE_DAYS} dní</dt><dd className={'tabular text-2xl font-semibold ' + (stale > 0 ? 'text-danger' : '')}>{stale}</dd></div>
      </dl>

      {rows.length === 0 ? <Empty>Zatiaľ nemáte aktívne obchody. Vzniknú z nového náboru.</Empty> : (
        <div className="scroll-hint -mx-4 overflow-x-auto px-4 pb-2 [--hint-bg:var(--color-surface)] sm:mx-0 sm:px-0">
          <ol className="grid grid-cols-[repeat(7,minmax(11.5rem,1fr))] gap-3">
            {cols.map((c) => (
              <li key={c.n} className="overflow-hidden rounded-2xl bg-surface p-2 pt-0">
                <span aria-hidden className={`-mx-2 mb-1 block h-1.5 ${TONE[STEP_TONES[(c.n - 1) % STEP_TONES.length]!].bar}`} />
                <h2 className="px-2 pb-2 pt-1 text-base font-semibold">
                  <span className="tabular mr-1 text-muted">{c.n}.</span>{c.title}
                  <span className="tabular ml-1 font-normal text-muted">({c.rows.length})</span>
                </h2>
                {c.expected > 0 && <p className="tabular px-2 pb-2 text-base text-muted">{eur(c.expected)}</p>}
                <ul className="space-y-2">
                  {c.rows.map((r) => (
                    <li key={r.id}>
                      <Link href={`/crm/nabory/${r.id}/`} className="block rounded-xl bg-white p-3 shadow-card ring-1 ring-subtle hover:ring-green-700">
                        <span className="block font-medium leading-snug">{r.title}</span>
                        {r.address && !r.title.toLowerCase().includes(r.address.toLowerCase()) && <span className="block text-base text-muted">{r.address}</span>}
                        <span className="mt-1 flex items-center justify-between gap-2 text-base">
                          <span className="tabular">{r.asking_price ? eur(r.asking_price) : '–'}</span>
                          <span className={'inline-flex shrink-0 items-center gap-1 whitespace-nowrap ' + (isStale(r, now) ? 'font-semibold text-danger' : 'text-muted')}>
                            <Clock aria-hidden className="size-4" />{daysInStep(r, now)} d
                          </span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </div>
      )}
    </>
  );
}
