import type { Metadata } from 'next';
import Link from '@/components/crm-link';
import { CalendarCheck, CalendarSync, Download, RefreshCw, Unplug } from 'lucide-react';
import { requireStaff } from '@/lib/crm/session';
import { Flash, PageTitle } from '@/components/crm-ui';
import { CalendarBoard, type ViewingPreset } from '@/components/calendar-board';
import {
  addDays, buildItems, gridRange, isCalView, monthKey, monthLabel, parseDay, parseMonth, shiftMonth, weekDays, weekLabel,
  type CalDeadline, type CalTask, type CalView, type DayCell,
} from '@/lib/crm/calendar';
import { todayBratislava } from '@/lib/crm/tasks';
import { loadMyDeadlines } from '@/lib/crm/deadline-load';
import { loadEvents } from '@/lib/crm/event-load';
import { googleConfigured } from '@/lib/crm/google-calendar';
import { disconnectGoogle, syncGoogleNow } from '@/app/crm/actions';
import { sealAvailable } from '@/lib/crm/secret-box';

export const metadata: Metadata = { title: 'Kalendár' };
export const dynamic = 'force-dynamic';

type Params = { v?: string; m?: string; d?: string; ok?: string; chyba?: string; obhliadka?: string; klient?: string; nabor?: string };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const href = (v: CalView, extra: { m?: string; d?: string }): string => {
  const q = new URLSearchParams({ v, ...extra });
  return `/crm/kalendar/?${q.toString()}`;
};

export default async function CalendarPage({ searchParams }: { searchParams: Promise<Params> }) {
  const sp = await searchParams;
  const { supa, me } = await requireStaff('broker', 'admin');
  const today = todayBratislava();
  const googleOn = googleConfigured() && sealAvailable();
  const { data: gLink } = googleOn ? await supa.from('google_calendar_links').select('last_sync_at').maybeSingle() : { data: null };
  const view: CalView = isCalView(sp.v) ? sp.v : 'mesiac';
  // Týždeň sa riadi dňom (?d), Mesiac a Zoznam mesiacom (?m). Dátum bez mesiaca určí mesiac, aby prepínanie pohľadov držalo miesto.
  const anchor = parseDay(sp.d, sp.m ? `${monthKey(parseMonth(sp.m).year, parseMonth(sp.m).month)}-01` : today);
  const { year, month } = sp.m ? parseMonth(sp.m) : { year: Number(anchor.slice(0, 4)), month: Number(anchor.slice(5, 7)) };

  let days: DayCell[]; let from: string; let to: string; let title: string;
  let prevHref: string; let nextHref: string; let todayHref: string;
  const cur = monthKey(year, month);
  if (view === 'tyzden') {
    days = weekDays(anchor, today); from = days[0]!.date; to = addDays(days[6]!.date, 1); title = weekLabel(days);
    prevHref = href(view, { d: addDays(anchor, -7) }); nextHref = href(view, { d: addDays(anchor, 7) }); todayHref = href(view, { d: today });
  } else {
    const g = gridRange(year, month);
    days = g.days.map((d) => ({ ...d, isToday: d.date === today })); from = g.from; to = g.to; title = monthLabel(year, month);
    const pv = shiftMonth(year, month, -1), nx = shiftMonth(year, month, 1);
    prevHref = href(view, { m: monthKey(pv.year, pv.month) }); nextHref = href(view, { m: monthKey(nx.year, nx.month) });
    todayHref = href(view, { m: today.slice(0, 7) });
  }

  const [{ data: tasks, error }, deadlines, ev] = await Promise.all([
    supa.from('crm_tasks').select('id, title, note, due_date, due_time, done_at').eq('owner_id', me.id).gte('due_date', from).lt('due_date', to).order('due_date').limit(500),
    loadMyDeadlines(supa, me.id, from, to),
    loadEvents(supa, from, to),
  ]);
  // Naplánovanie obhliadky z detailu klienta alebo náboru: formulár sa otvorí predvyplnený a väzba sa ukladá s udalosťou.
  let preset: ViewingPreset | null = null;
  if (sp.obhliadka) {
    const cid = sp.klient && UUID_RE.test(sp.klient) ? sp.klient : null;
    const mid = sp.nabor && UUID_RE.test(sp.nabor) ? sp.nabor : null;
    const [{ data: pc }, { data: pm }] = await Promise.all([
      cid ? supa.from('clients').select('id, full_name').eq('id', cid).maybeSingle() : Promise.resolve({ data: null }),
      mid ? supa.from('mandates').select('id, title').eq('id', mid).maybeSingle() : Promise.resolve({ data: null }),
    ]);
    const c = pc as { id: string; full_name: string } | null; const m = pm as { id: string; title: string } | null;
    preset = { clientId: c?.id ?? null, clientName: c?.full_name ?? null, mandateId: m?.id ?? null, mandateTitle: m?.title ?? null };
  }
  const items = buildItems(ev.events, (tasks ?? []) as CalTask[], deadlines as CalDeadline[], today);

  const mini = gridRange(year, month);
  const mp = shiftMonth(year, month, -1), mn = shiftMonth(year, month, 1);
  const miniSelected = view === 'tyzden' ? anchor : '';
  const defaultDate = view === 'tyzden' ? anchor : (today.startsWith(cur) ? today : `${cur}-01`);
  const baseMonth = view === 'tyzden' ? anchor.slice(0, 7) : cur;
  const nowWeekAnchor = view === 'tyzden' ? anchor : defaultDate;

  return (
    <>
      <PageTitle lead="Vaše udalosti, úlohy s termínom a termíny náborov na jednom mieste. Súkromné udalosti vidíte len vy.">Kalendár</PageTitle>
      <Flash ok={sp.ok} error={sp.chyba} />
      {(error || ev.failed) && <p role="alert" className="mb-4 rounded-xl bg-danger-bg p-3 text-danger">{error ? 'Kalendár sa nepodarilo načítať.' : 'Udalosti sa zatiaľ nepodarilo načítať, úlohy a termíny vidíte.'}</p>}
      <CalendarBoard
        view={view} items={items} days={days} today={today} title={title}
        prevHref={prevHref} nextHref={nextHref} todayHref={todayHref}
        viewHrefs={{
          mesiac: href('mesiac', { m: baseMonth }),
          tyzden: href('tyzden', { d: nowWeekAnchor }),
          zoznam: href('zoznam', { m: baseMonth }),
        }}
        mini={{
          label: monthLabel(year, month),
          prevHref: href(view, view === 'tyzden' ? { d: `${monthKey(mp.year, mp.month)}-01` } : { m: monthKey(mp.year, mp.month) }),
          nextHref: href(view, view === 'tyzden' ? { d: `${monthKey(mn.year, mn.month)}-01` } : { m: monthKey(mn.year, mn.month) }),
          days: mini.days.map((d) => ({ ...d, isToday: d.date === today, href: href('tyzden', { d: d.date }) })),
          selected: miniSelected,
        }}
        defaultDate={defaultDate} back={{ v: view, m: baseMonth, d: view === 'tyzden' ? anchor : '' }} weekPrefix="/crm/kalendar/?v=tyzden&d=" preset={preset}
      />
      <div className="mt-6 flex flex-wrap gap-2">
        {googleOn && !gLink && <a href="/api/google/start/" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-white px-3 font-medium shadow-card ring-1 ring-subtle hover:bg-green-50"><CalendarCheck aria-hidden className="size-4" /> Prepojiť Google kalendár</a>}
        {googleOn && gLink && (
          <>
            <form action={syncGoogleNow}><input type="hidden" name="spat" value="kalendar" /><button type="submit" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-white px-3 font-medium shadow-card ring-1 ring-subtle hover:bg-green-50"><RefreshCw aria-hidden className="size-4" /> Synchronizovať teraz</button></form>
            <form action={disconnectGoogle}><input type="hidden" name="spat" value="kalendar" /><button type="submit" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-white px-3 font-medium shadow-card ring-1 ring-subtle hover:bg-green-50"><Unplug aria-hidden className="size-4" /> Odpojiť Google kalendár</button></form>
          </>
        )}
        {!googleOn && <Link href="/crm/ucet/#kalendar" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-white px-3 font-medium shadow-card ring-1 ring-subtle hover:bg-green-50"><CalendarSync aria-hidden className="size-4" /> Prepojiť s mojím kalendárom</Link>}
        <a href="/crm/kalendar/ics/" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-white px-3 font-medium shadow-card ring-1 ring-subtle hover:bg-green-50"><Download aria-hidden className="size-4" /> Stiahnuť .ics</a>
      </div>
    </>
  );
}
