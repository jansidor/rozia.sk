import type { Metadata } from 'next';
import Link from '@/components/crm-link';
import { requireStaff } from '@/lib/crm/session';
import { Empty, PageTitle } from '@/components/crm-ui';
import { loadOpenDeadlines } from '@/lib/crm/deadline-load';
import { URGENCY_LABEL, URGENCY_ORDER, daysPhrase, daysUntil, deadlineTitle, groupDeadlines } from '@/lib/crm/deadlines';
import { dueLabel, todayBratislava } from '@/lib/crm/tasks';

export const metadata: Metadata = { title: 'Termíny a lehoty' };
export const dynamic = 'force-dynamic';

export default async function Deadlines({ searchParams }: { searchParams: Promise<{ vsetky?: string }> }) {
  const sp = await searchParams;
  const { supa, me } = await requireStaff('broker', 'admin');
  const all = me.role === 'admin' && sp.vsetky === '1';
  const today = todayBratislava();
  const rows = await loadOpenDeadlines(supa, all ? null : me.id);
  const names = new Map<string, string>();
  if (all) {
    const { data } = await supa.from('staff').select('id, full_name').in('role', ['broker', 'admin']).limit(200);
    for (const s of (data ?? []) as { id: string; full_name: string }[]) names.set(s.id, s.full_name);
  }
  const groups = groupDeadlines(rows, today);
  const tone = { po_termine: 'text-danger', dnes: 'text-danger', do_3_dni: 'text-warning', do_7_dni: '', neskor: '' } as const;

  return (
    <>
      <PageTitle lead="Lehoty rezervácií a zmlúv vašich aktívnych náborov od najbližšej. Aby vám žiadny koniec neušiel, každé ráno vám príde aj e-mail s lehotami do 3 dní.">Termíny a lehoty</PageTitle>
      {me.role === 'admin' && (
        <nav aria-label="Zobrazenie termínov" className="mb-4">
          <ul className="flex w-max gap-1 rounded-xl bg-white p-1 shadow-card ring-1 ring-subtle">
            {[{ v: false, label: 'Moje' }, { v: true, label: 'Všetky nábory' }].map((o) => (
              <li key={o.label}>
                <Link href={o.v ? '/crm/terminy/?vsetky=1' : '/crm/terminy/'} aria-current={all === o.v ? 'page' : undefined}
                  className={'inline-flex min-h-10 items-center rounded-lg px-3 text-base font-medium ' + (all === o.v ? 'bg-green-950 text-white' : 'text-green-950 hover:bg-green-50')}>{o.label}</Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
      {rows.length === 0 ? <Empty>Žiadne termíny. Zapíšu sa sami, keď vygenerujete rezervačnú dohodu alebo zmluvu o sprostredkovaní s dátumom, alebo ich pridáte v detaile náboru.</Empty> : (
        <div className="space-y-6">
          {URGENCY_ORDER.filter((k) => groups[k].length > 0).map((k) => (
            <section key={k} aria-labelledby={`u-${k}`}>
              <h2 id={`u-${k}`} className={'mb-2 text-lg font-semibold ' + tone[k]}>{URGENCY_LABEL[k]} <span className="tabular text-muted">({groups[k].length})</span></h2>
              <ul className="space-y-2">
                {groups[k].map((d) => (
                  <li key={d.id}>
                    <Link href={`/crm/nabory/${d.mandate_id}/`} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white p-3 shadow-card ring-1 ring-subtle hover:bg-green-50">
                      <span className="min-w-0">
                        <span className="block font-medium">{deadlineTitle(d, null)}</span>
                        <span className="block truncate text-muted">{d.mandateTitle}{all && names.get(d.brokerId) ? ` · ${names.get(d.brokerId)}` : ''}</span>
                      </span>
                      <span className={'tabular text-left font-medium sm:text-right ' + tone[k]}>{dueLabel(d.due_date, today)}<span className="block text-base font-normal text-muted">{daysPhrase(daysUntil(d.due_date, today))}</span></span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
