import { birthdayHref, birthdayLabel, daysUntilBirthday, type Birthday } from '@/lib/crm/birthdays';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { requireStaff } from '@/lib/crm/session';
import { PageTitle } from '@/components/crm-ui';
import { CountUp } from '@/components/count-up';
import { CrmTicker, type TickerItem } from '@/components/crm-ticker';
import { QuickActions, type QuickAction } from '@/components/crm-quick-actions';
import { propertyTypeLabel } from '@/lib/crm/mandate';
import { ArrowUpRight, Building2, Check, ClipboardList, Users } from 'lucide-react';
import { hideStart } from '../actions';
import { START_HIDDEN_COOKIE, showStart, startSteps } from '@/lib/crm/onboarding';
import { addDaysIso, todayBratislava } from '@/lib/crm/tasks';
import { loadOpenDeadlines } from '@/lib/crm/deadline-load';
import { urgentCount } from '@/lib/crm/deadlines';
import { Button } from '@/components/ui/button';
import { waitInfo } from '@/lib/crm/waiting';
import { stalledDeals } from '@/lib/crm/pipeline';
import { staleClients, staleLabel, STALE_DAYS, type StaleClient, type StaleTouch } from '@/lib/crm/stale';

export const metadata: Metadata = { title: 'Prehľad' };

async function count(q: PromiseLike<{ count: number | null }>): Promise<number> {
  return (await q).count ?? 0;
}

export default async function CrmHome() {
  const { supa, me } = await requireStaff();
  if (me.role === 'lawyer') redirect('/crm/pravnik/');
  const head = { count: 'exact' as const, head: true };
  const defs: { label: string; q: PromiseLike<{ count: number | null }>; href: string }[] =
    me.role === 'broker'
      ? [
          { label: 'Moje ocenenia', q: supa.from('valuations').select('id', head).eq('assigned_to', me.id).eq('status', 'pridelene'), href: '/crm/ocenenia/' },
          { label: 'Nepridelené, ktoré si môžete vziať', q: supa.from('valuations').select('id', head).eq('status', 'nepridelene'), href: '/crm/nepridelene/' },
          { label: 'Moje aktívne nábory', q: supa.from('mandates').select('id', head).eq('status', 'aktivny'), href: '/crm/nabory/' },
        ]
      : me.role === 'admin'
        ? [
            { label: 'Na pridelenie', q: supa.from('valuations').select('id', head).eq('status', 'nepridelene'), href: '/crm/pridelenie/' },
            { label: 'Aktívne nábory', q: supa.from('mandates').select('id', head).eq('status', 'aktivny'), href: '/crm/nabory/' },
            { label: 'Financovanie sa rieši', q: supa.from('mandates').select('id', head).eq('financing_status', 'riesi_sa'), href: '/crm/financovanie/?stav=riesi_sa' },
          ]
        : [
            { label: 'Chcú financovanie cez nás', q: supa.from('mandates').select('id', head).eq('financing_wanted', true).eq('status', 'aktivny'), href: '/crm/financovanie/?cez=nas' },
            { label: 'Nové nábory na posúdenie', q: supa.from('mandates').select('id', head).eq('financing_status', 'nove'), href: '/crm/financovanie/?stav=nove' },
            { label: 'Rieši sa', q: supa.from('mandates').select('id', head).eq('financing_status', 'riesi_sa'), href: '/crm/financovanie/?stav=riesi_sa' },
          ];
  // Tri počty naraz (predtým po jednom za sebou).
  const values = await Promise.all(defs.map((d) => count(d.q)));
  const cards = defs.map((d, i) => ({ label: d.label, value: values[i]!, href: d.href }));

  // Pás aktivity z reálnych údajov; RLS ukáže každej role len to, čo jej patrí.
  const [vals, sold] = await Promise.all([
    supa.from('valuations').select('id, property_type, city_slug, area_m2, created_at').order('created_at', { ascending: false }).limit(4),
    supa.from('mandates').select('id, title, closed_at').eq('status', 'predany').not('closed_at', 'is', null).order('closed_at', { ascending: false }).limit(3),
  ]);
  const ticker: TickerItem[] = [
    ...((vals.data ?? []) as { id: string; property_type: string | null; city_slug: string | null; area_m2: number | null; created_at: string }[]).map((v): TickerItem => ({
      id: `v${v.id}`, kind: 'lead', date: v.created_at,
      text: [propertyTypeLabel(v.property_type), v.city_slug, v.area_m2 ? `${v.area_m2} m²` : null].filter(Boolean).join(', '),
    })),
    ...((sold.data ?? []) as { id: string; title: string; closed_at: string }[]).map((m): TickerItem => ({ id: `m${m.id}`, kind: 'sold', date: m.closed_at, text: m.title })),
  ].sort((a, b) => b.date.localeCompare(a.date));

  const actions: QuickAction[] = [];
  if (me.role === 'broker' || me.role === 'admin') actions.push({ href: '/crm/nabory/', label: 'Nehnuteľnosti', icon: <Building2 className="size-5" /> });
  actions.push({ href: '/crm/klienti/', label: 'Klienti', icon: <Users className="size-5" /> });
  if (me.role === 'broker') actions.push({ href: '/crm/ocenenia/', label: 'Moje ocenenia', icon: <ClipboardList className="size-5" /> });
  if (me.role === 'admin') actions.push({ href: '/crm/pridelenie/', label: 'Na pridelenie', icon: <ClipboardList className="size-5" /> });

  // Maklér: čo je dnes na rade a (kým nie je hotové) tri kroky k prvému úžitku.
  const isBroker = me.role === 'broker';
  const today = todayBratislava();
  const [dueTasks, openDeadlines, nClients, nMandates, nTasks, hiddenCookie] = isBroker
    ? await Promise.all([
        supa.from('crm_tasks').select('id, title, due_date', { count: 'exact' }).eq('owner_id', me.id).is('done_at', null).not('due_date', 'is', null).lte('due_date', today).order('due_date').limit(5),
        loadOpenDeadlines(supa, me.id, addDaysIso(today, 4)),
        count(supa.from('clients').select('id', head).eq('owner_id', me.id).is('anonymized_at', null)),
        count(supa.from('mandates').select('id', head)),
        count(supa.from('crm_tasks').select('id', head).eq('owner_id', me.id)),
        cookies().then((c) => c.get(START_HIDDEN_COOKIE)?.value === '1'),
      ])
    : [null, [], 0, 0, 0, true] as const;
  const dueList = ((dueTasks?.data ?? []) as { id: string; title: string; due_date: string }[]);
  const dueCount = dueTasks?.count ?? 0;
  const urgent = urgentCount([...openDeadlines], today);
  // Klienti bez kontaktu 21+ dní (poznámka alebo úloha), bez otvorenej úlohy; najviac 200 najstarších klientov makléra.
  let stale: ReturnType<typeof staleClients> = [];
  if (isBroker && nClients > 0) {
    const cutoff = addDaysIso(today, -STALE_DAYS);
    const { data: cl } = await supa.from('clients').select('id, full_name, created_at').eq('owner_id', me.id).is('anonymized_at', null).lte('created_at', cutoff + 'T23:59:59Z').order('created_at').limit(200);
    const clients = (cl ?? []) as StaleClient[];
    if (clients.length > 0) {
      const ids = clients.map((x) => x.id);
      const [notes, tasks] = await Promise.all([
        supa.from('client_notes').select('client_id, created_at').in('client_id', ids).gte('created_at', cutoff),
        supa.from('crm_tasks').select('client_id, created_at, done_at').in('client_id', ids).or(`done_at.is.null,created_at.gte.${cutoff},done_at.gte.${cutoff}`),
      ]);
      const touches: StaleTouch[] = [
        ...((notes.data ?? []) as { client_id: string; created_at: string }[]).map((n) => ({ client_id: n.client_id, at: n.created_at })),
        ...((tasks.data ?? []) as { client_id: string; created_at: string; done_at: string | null }[]).map((t) => ({ client_id: t.client_id, at: t.done_at ?? t.created_at })),
      ];
      const open = new Set(((tasks.data ?? []) as { client_id: string; done_at: string | null }[]).filter((t) => !t.done_at).map((t) => t.client_id));
      stale = staleClients(clients, touches, open, today);
    }
  }
  // Obchody makléra, ktoré stoja v jednom kroku 14+ dní.
  const stalled = isBroker
    ? stalledDeals(((await supa.from('mandates').select('id, title, deal_step_at, updated_at').eq('broker_id', me.id).eq('status', 'aktivny').limit(200)).data ?? []) as { id: string; title: string; deal_step_at: string | null; updated_at: string }[], new Date())
    : [];
  // Nové dopyty pridelené maklérovi za posledné 3 dni (čakajú na prvý kontakt).
  const freshLeads = isBroker
    ? (((await supa.from('valuations').select('id, assigned_at, client:clients(full_name)').eq('assigned_to', me.id).eq('status', 'pridelene').gte('assigned_at', new Date(Date.now() - 3 * 86_400_000).toISOString()).order('assigned_at', { ascending: false }).limit(3)).data ?? []) as unknown as { id: string; assigned_at: string; client: { full_name: string } | { full_name: string }[] | null }[])
    : [];
  const steps = startSteps({ clients: nClients, mandates: nMandates, tasks: nTasks });
  // Narodeniny kolegov a vlastných klientov na najbližších 7 dní (upcoming_birthdays, 0064). Chyba (migrácia ešte nebeží) kartu len skryje.
  const birthdays: Birthday[] = me.role === 'broker' || me.role === 'admin'
    ? (((await supa.rpc('upcoming_birthdays', { p_days: 7 })).data ?? []) as Birthday[])
    : [];

  return (
    <>
      <CrmTicker items={ticker} />
      <PageTitle lead={`Prihlásený: ${me.fullName}`}>Prehľad</PageTitle>
      {isBroker && showStart(steps, hiddenCookie) && (
        <section aria-labelledby="zaciatok" className="mb-6 rounded-2xl border border-subtle bg-white p-5 shadow-card">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id="zaciatok" className="text-xl font-semibold">Začnite tromi krokmi</h2>
              <p className="mt-1 text-muted">Hotové za pár minút. Ostatné položky menu sa vám odomknú samy, keď ich budete potrebovať.</p>
            </div>
            <form action={hideStart}><Button type="submit" variant="secondary" size="sm">Skryť</Button></form>
          </div>
          <ol className="mt-4 grid gap-3 md:grid-cols-3">
            {steps.map((st, i) => (
              <li key={st.key} className={'rounded-xl border p-4 ' + (st.done ? 'border-success bg-green-50' : 'border-subtle')}>
                <p className="flex items-center gap-2 font-semibold">
                  <span aria-hidden className={'grid size-7 shrink-0 place-items-center rounded-full text-base ' + (st.done ? 'bg-success text-white' : 'bg-green-950 text-white')}>{st.done ? <Check className="size-4" /> : i + 1}</span>
                  {st.title}{st.done && <span className="sr-only"> (hotovo)</span>}
                </p>
                <p className="mt-2 text-muted">{st.hint}</p>
                {!st.done && <Link href={st.href} className="mt-3 inline-flex min-h-11 items-center font-semibold text-green-800 underline underline-offset-2">{st.cta}</Link>}
              </li>
            ))}
          </ol>
        </section>
      )}
      {isBroker && (
        <section aria-labelledby="dnes" className="mb-6 rounded-2xl border border-subtle bg-white p-5 shadow-card">
          <h2 id="dnes" className="text-xl font-semibold">Dnes na rade</h2>
          {dueList.length === 0 && urgent === 0 && stale.length === 0 && stalled.length === 0 && freshLeads.length === 0 ? (
            <p className="mt-2 text-muted">Nič nehorí. Úlohy a termíny, ktoré treba riešiť, sa ukážu tu.</p>
          ) : (
            <ul className="mt-3 divide-y divide-subtle">
              {dueList.map((t) => (
                <li key={t.id}>
                  <Link href="/crm/ulohy/" className="flex min-h-11 items-center justify-between gap-3 py-2 hover:text-green-800">
                    <span>{t.title}</span>
                    <span className={'shrink-0 ' + (t.due_date < today ? 'font-semibold text-danger' : 'text-muted')}>{t.due_date < today ? 'po termíne' : 'dnes'}</span>
                  </Link>
                </li>
              ))}
              {dueCount > dueList.length && <li><Link href="/crm/ulohy/" className="flex min-h-11 items-center py-2 font-semibold text-green-800 underline underline-offset-2">Ďalších {dueCount - dueList.length} úloh</Link></li>}
              {urgent > 0 && (
                <li>
                  <Link href="/crm/terminy/" className="flex min-h-11 items-center justify-between gap-3 py-2 hover:text-green-800">
                    <span>Termíny a lehoty, ktoré sa blížia alebo uplynuli</span>
                    <span className="shrink-0 font-semibold text-danger">{urgent}</span>
                  </Link>
                </li>
              )}
              {freshLeads.map((v) => {
                const w = waitInfo(v.assigned_at, new Date());
                const name = (Array.isArray(v.client) ? v.client[0] : v.client)?.full_name ?? 'klient';
                return (
                  <li key={v.id}>
                    <Link href={`/crm/ocenenia/${v.id}/`} className="flex min-h-11 items-center justify-between gap-3 py-2 hover:text-green-800">
                      <span>Nový dopyt: zavolať {name}</span>
                      <span className={'shrink-0 ' + (w?.level === 'late' ? 'font-semibold text-danger' : 'text-muted')}>{w?.label.replace('čaká', 'pridelené pred') ?? ''}</span>
                    </Link>
                  </li>
                );
              })}
              {stalled.slice(0, 3).map((d) => (
                <li key={d.id}>
                  <Link href={`/crm/nabory/${d.id}/`} className="flex min-h-11 items-center justify-between gap-3 py-2 hover:text-green-800">
                    <span>Obchod stojí: {d.title}</span>
                    <span className="shrink-0 text-muted">{d.days} dní v kroku</span>
                  </Link>
                </li>
              ))}
              {stale.slice(0, 5).map((r) => (
                <li key={r.id}>
                  <Link href={`/crm/klienti/${r.id}/`} className="flex min-h-11 items-center justify-between gap-3 py-2 hover:text-green-800">
                    <span>Ozvať sa: {r.full_name}</span>
                    <span className="shrink-0 text-muted">{staleLabel(r.days)}</span>
                  </Link>
                </li>
              ))}
              {stale.length > 5 && <li><Link href="/crm/klienti/" className="flex min-h-11 items-center py-2 font-semibold text-green-800 underline underline-offset-2">Ďalších {stale.length - 5} klientov bez kontaktu</Link></li>}
            </ul>
          )}
        </section>
      )}
      {birthdays.length > 0 && (
        <section aria-labelledby="narodeniny" className="mb-6 rounded-2xl border border-subtle bg-white p-5 shadow-card">
          <h2 id="narodeniny" className="text-xl font-semibold">Narodeniny do 7 dní</h2>
          <ul className="mt-3 divide-y divide-subtle">
            {birthdays.slice(0, 8).map((b) => {
              const href = birthdayHref(b);
              const row = (
                <span className="flex min-h-11 items-center justify-between gap-3 py-2">
                  <span>{b.who} <span className="text-muted">· {b.kind === 'kolega' ? 'kolega' : 'klient'}</span></span>
                  <span className="shrink-0 font-semibold">{birthdayLabel(daysUntilBirthday(b.on_date, today))}</span>
                </span>
              );
              return <li key={`${b.kind}-${b.entity_id}`}>{href ? <Link href={href} className="block hover:text-green-800">{row}</Link> : row}</li>;
            })}
          </ul>
        </section>
      )}
      <ul className="grid gap-4 sm:grid-cols-3">
        {cards.map((c) => (
          <li key={c.label}>
            <Link href={c.href} className="crm-kpi lift group relative block overflow-hidden rounded-2xl border border-subtle bg-white p-5 shadow-card hover:border-green-700 hover:shadow-lift">
              <ArrowUpRight aria-hidden className="absolute right-4 top-4 size-5 text-green-500 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
              <span className="block text-4xl font-semibold"><CountUp value={c.value} /></span>
              <span className="mt-1 block text-muted">{c.label}</span>
            </Link>
          </li>
        ))}
      </ul>
      <QuickActions actions={actions} />
    </>
  );
}
