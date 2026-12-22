import type { Metadata } from 'next';
import Link from 'next/link';
import { Check, RotateCcw, Trash2 } from 'lucide-react';
import { requireStaff } from '@/lib/crm/session';
import { Empty, Flash, PageTitle } from '@/components/crm-ui';
import { inputStyles } from '@/components/ui/field';
import { addTask, deleteTask, setTaskDone } from '@/app/crm/actions';
import { TASK_GROUP_LABEL, TASK_GROUP_ORDER, dueLabel, groupTasks, timeLabel, todayBratislava, type TaskRow } from '@/lib/crm/tasks';

export const metadata: Metadata = { title: 'Úlohy' };
export const dynamic = 'force-dynamic';

export default async function Tasks({ searchParams }: { searchParams: Promise<{ ok?: string; chyba?: string; vsetky?: string }> }) {
  const sp = await searchParams;
  const { supa, me } = await requireStaff('broker', 'admin');
  const isAdmin = me.role === 'admin';
  const all = isAdmin && sp.vsetky === '1';

  let query = supa.from('crm_tasks').select('id, title, note, due_date, due_time, done_at, owner_id, client_id, mandate_id').order('due_date', { ascending: true, nullsFirst: false }).limit(500);
  if (!all) query = query.eq('owner_id', me.id);
  const [{ data, error }, { data: staffData }] = await Promise.all([
    query,
    isAdmin ? supa.from('staff').select('id, full_name').in('role', ['broker', 'admin']).eq('active', true).order('full_name').limit(200) : Promise.resolve({ data: null }),
  ]);
  const tasks = (data ?? []) as TaskRow[];
  const staff = (staffData ?? []) as { id: string; full_name: string }[];
  const names = new Map(staff.map((s) => [s.id, s.full_name]));
  const today = todayBratislava();
  const groups = groupTasks(tasks, today);
  const open = tasks.filter((t) => !t.done_at).length;

  return (
    <>
      <PageTitle lead="Čo treba spraviť a dokedy. Zavolať klientovi, pripraviť obhliadku, dotiahnuť doklad.">Úlohy</PageTitle>
      <Flash ok={sp.ok} error={sp.chyba ?? (error ? 'Úlohy sa nepodarilo načítať.' : undefined)} />

      <form action={addTask} className="mb-6 grid gap-3 rounded-2xl bg-white p-4 shadow-card ring-1 ring-subtle sm:grid-cols-[1fr_11rem_8rem_auto]">
        <label className="block">
          <span className="mb-1 block text-base font-medium">Nová úloha</span>
          <input name="title" required maxLength={200} placeholder="Napr. Zavolať pán Novák ohľadom LV" className={inputStyles} />
        </label>
        <label className="block">
          <span className="mb-1 block text-base font-medium">Termín</span>
          <input name="due" type="date" defaultValue={today} className={inputStyles} />
        </label>
        <label className="block">
          <span className="mb-1 block text-base font-medium">Čas <span className="font-normal text-muted">(nepovinný)</span></span>
          <input name="time" type="time" className={inputStyles} />
        </label>
        <div className="flex items-end"><button type="submit" className="min-h-11 w-full rounded-xl bg-green-950 px-5 font-semibold text-white hover:bg-green-900 sm:w-auto">Pridať</button></div>
        {isAdmin && staff.length > 0 && (
          <label className="block sm:col-span-3">
            <span className="mb-1 block text-base font-medium">Pre koho</span>
            <select name="owner" defaultValue={me.id} className={inputStyles}>
              {staff.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
            </select>
          </label>
        )}
        <label className="block sm:col-span-4">
          <span className="mb-1 block text-base font-medium">Poznámka <span className="font-normal text-muted">(nepovinná, bez rodných čísel)</span></span>
          <input name="note" maxLength={1000} className={inputStyles} />
        </label>
      </form>

      {isAdmin && (
        <nav aria-label="Zobrazenie úloh" className="mb-4">
          <ul className="flex w-max gap-1 rounded-xl bg-white p-1 shadow-card ring-1 ring-subtle">
            {[{ v: false, label: 'Moje' }, { v: true, label: 'Všetky úlohy' }].map((o) => (
              <li key={o.label}>
                <Link href={o.v ? '/crm/ulohy/?vsetky=1' : '/crm/ulohy/'} aria-current={all === o.v ? 'page' : undefined}
                  className={'inline-flex min-h-10 items-center rounded-lg px-3 text-base font-medium ' + (all === o.v ? 'bg-green-950 text-white' : 'text-green-950 hover:bg-green-50')}>{o.label}</Link>
              </li>
            ))}
          </ul>
        </nav>
      )}

      {tasks.length === 0 ? <Empty>Zatiaľ nemáte žiadne úlohy. Pridajte prvú vyššie.</Empty> : open === 0 && groups.hotove.length === 0 ? <Empty>Všetko je hotové.</Empty> : (
        <div className="space-y-6">
          {TASK_GROUP_ORDER.filter((k) => groups[k].length > 0).map((k) => (
            <section key={k} aria-labelledby={`g-${k}`}>
              <h2 id={`g-${k}`} className={'mb-2 text-lg font-semibold ' + (k === 'po_termine' ? 'text-danger' : '')}>
                {TASK_GROUP_LABEL[k]} <span className="tabular text-muted">({groups[k].length})</span>
              </h2>
              <ul className="space-y-2">
                {groups[k].map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center gap-3 rounded-xl bg-white p-3 shadow-card ring-1 ring-subtle">
                    <form action={setTaskDone}>
                      <input type="hidden" name="id" value={t.id} />
                      <input type="hidden" name="done" value={t.done_at ? '0' : '1'} />
                      <button type="submit" aria-label={t.done_at ? `Znovu otvoriť: ${t.title}` : `Hotovo: ${t.title}`}
                        className="grid size-11 place-items-center rounded-full border-2 border-green-950 text-green-950 hover:bg-green-50">
                        {t.done_at ? <RotateCcw aria-hidden className="size-5" /> : <Check aria-hidden className="size-5" />}
                      </button>
                    </form>
                    <div className="min-w-0 flex-1">
                      <p className={'font-medium ' + (t.done_at ? 'text-muted line-through' : '')}>{t.title}</p>
                      <p className="text-base text-muted">
                        {dueLabel(t.due_date, today)}{t.due_time ? ` ${timeLabel(t.due_time)}` : ''}
                        {all && names.get(t.owner_id) ? ` · ${names.get(t.owner_id)}` : ''}
                        {t.note ? ` · ${t.note}` : ''}
                        {t.client_id && <> · <Link className="text-green-700 underline" href={`/crm/klienti/${t.client_id}/`}>klient</Link></>}
                        {t.mandate_id && <> · <Link className="text-green-700 underline" href={`/crm/nabory/${t.mandate_id}/`}>nehnuteľnosť</Link></>}
                      </p>
                    </div>
                    <form action={deleteTask}>
                      <input type="hidden" name="id" value={t.id} />
                      <button type="submit" aria-label={`Zmazať: ${t.title}`} className="grid size-11 place-items-center rounded-full text-muted hover:bg-surface hover:text-danger"><Trash2 aria-hidden className="size-5" /></button>
                    </form>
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
