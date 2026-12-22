import type { Metadata } from 'next';
import Link from 'next/link';
import { ChevronLeft, CalendarSync, ChevronRight, Download } from 'lucide-react';
import { requireStaff } from '@/lib/crm/session';
import { PageTitle } from '@/components/crm-ui';
import { monthGrid, monthKey, monthLabel, parseMonth, shiftMonth, type CalTask } from '@/lib/crm/calendar';
import { timeLabel, todayBratislava } from '@/lib/crm/tasks';
import { loadMyDeadlines } from '@/lib/crm/deadline-load';

export const metadata: Metadata = { title: 'Kalendár' };
export const dynamic = 'force-dynamic';

const WEEKDAYS = ['Po', 'Ut', 'St', 'Št', 'Pi', 'So', 'Ne'];

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const sp = await searchParams;
  const { supa, me } = await requireStaff('broker', 'admin');
  const { year, month } = parseMonth(sp.m);
  const today = todayBratislava();
  const from = `${monthKey(year, month)}-01`;
  const next = shiftMonth(year, month, 1);
  const to = `${monthKey(next.year, next.month)}-01`;
  const { data, error } = await supa.from('crm_tasks').select('id, title, note, due_date, due_time, done_at')
    .eq('owner_id', me.id).gte('due_date', from).lt('due_date', to).order('due_date').limit(500);
  const deadlines = await loadMyDeadlines(supa, me.id, from, to);
  const days = monthGrid(year, month, (data ?? []) as CalTask[], today, deadlines);
  const prev = shiftMonth(year, month, -1);
  const navLink = 'inline-flex min-h-11 items-center gap-1 rounded-xl bg-white px-3 font-medium shadow-card ring-1 ring-subtle hover:bg-green-50';

  return (
    <>
      <PageTitle lead="Termíny vašich úloh a náborov: lehota rezervácie, koniec zmluvy o sprostredkovaní a ďalšie. Úlohu pridáte v Úlohách, termín náboru v detaile náboru alebo vygenerovaním zmluvy.">Kalendár</PageTitle>
      {error && <p role="alert" className="mb-4 rounded-xl bg-danger-bg p-3 text-danger">Kalendár sa nepodarilo načítať.</p>}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Link href={`/crm/kalendar/?m=${monthKey(prev.year, prev.month)}`} className={navLink} aria-label="Predošlý mesiac"><ChevronLeft aria-hidden className="size-4" /></Link>
          <h2 className="min-w-40 text-center text-xl font-semibold capitalize">{monthLabel(year, month)}</h2>
          <Link href={`/crm/kalendar/?m=${monthKey(next.year, next.month)}`} className={navLink} aria-label="Nasledujúci mesiac"><ChevronRight aria-hidden className="size-4" /></Link>
          <Link href="/crm/kalendar/" className={navLink}>Dnes</Link>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/crm/ucet/#kalendar" className={navLink}><CalendarSync aria-hidden className="size-4" /> Prepojiť s mojím kalendárom</Link>
          <a href="/crm/kalendar/ics/" className={navLink}><Download aria-hidden className="size-4" /> Stiahnuť .ics</a>
        </div>
      </div>

      <div className="hidden grid-cols-7 gap-px overflow-hidden rounded-2xl bg-subtle ring-1 ring-subtle md:grid">
        {WEEKDAYS.map((w) => <div key={w} className="bg-white px-2 py-1 text-center font-medium text-muted">{w}</div>)}
        {days.map((d) => (
          <div key={d.date} className={'min-h-28 p-1.5 ' + (d.inMonth ? 'bg-white' : 'bg-surface text-muted')}>
            <span className={'tabular inline-flex size-7 items-center justify-center rounded-full font-medium ' + (d.isToday ? 'bg-green-950 text-white' : '')}>{Number(d.date.slice(8))}</span>
            <ul className="mt-1 space-y-1">
              {d.deadlines.map((x) => (
                <li key={x.id}><Link href={`/crm/nabory/${x.mandate_id}/`} className="block truncate rounded-md bg-warning-bg px-1.5 py-0.5 font-medium text-warning hover:underline" title={x.title}>{x.title}</Link></li>
              ))}
              {d.tasks.map((t) => (
                <li key={t.id}><Link href="/crm/ulohy/" className={'block truncate rounded-md px-1.5 py-0.5 hover:bg-green-50 ' + (t.done_at ? 'text-muted line-through' : d.date < today ? 'bg-danger-bg text-danger' : 'bg-green-50 text-green-950')} title={t.title}>{t.due_time ? `${timeLabel(t.due_time)} ` : ''}{t.title}</Link></li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <ul className="space-y-2 md:hidden">
        {days.filter((d) => d.inMonth && (d.tasks.length > 0 || d.deadlines.length > 0)).map((d) => (
          <li key={d.date} className="rounded-2xl border border-subtle bg-white p-3 shadow-card">
            <p className={'font-semibold ' + (d.isToday ? 'text-green-700' : '')}>{Number(d.date.slice(8))}. {Number(d.date.slice(5, 7))}.{d.isToday ? ' · dnes' : ''}</p>
            <ul className="mt-1 space-y-1">
              {d.deadlines.map((x) => <li key={x.id}><Link href={`/crm/nabory/${x.mandate_id}/`} className="font-medium text-warning">{x.title}</Link></li>)}
              {d.tasks.map((t) => <li key={t.id}><Link href="/crm/ulohy/" className={t.done_at ? 'text-muted line-through' : d.date < today ? 'text-danger' : ''}>{t.due_time ? `${timeLabel(t.due_time)} ` : ''}{t.title}</Link></li>)}
            </ul>
          </li>
        ))}
        {days.every((d) => !d.inMonth || (d.tasks.length === 0 && d.deadlines.length === 0)) && <li className="rounded-2xl border border-subtle bg-white p-4 text-muted shadow-card">V tomto mesiaci nemáte žiadne úlohy s termínom.</li>}
      </ul>
    </>
  );
}
