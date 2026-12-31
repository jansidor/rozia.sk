import type { Birthday } from '@/lib/crm/birthdays';
import { BirthdaysCard, CareerCard, CongratsCard, ListingsPair, RankingCard } from '@/components/crm-dashboard-cards';
import type { CareerStatus } from '@/lib/crm/career';
import { nameDayLine, previousMonthRange } from '@/lib/crm/dashboard';
import { nameDayFor } from '@/lib/crm/name-days';
import { parseRankingKey, RANKING_DAYS, type RankingRow } from '@/lib/crm/ranking';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { DashboardMessages, DashboardMessagesSkeleton } from '@/components/dashboard-messages';
import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { requireStaff } from '@/lib/crm/session';
import { signedUrls } from '@/lib/crm/service';
import { STAFF_PHOTO_BUCKET } from '@/lib/crm/profile';
import { PageTitle } from '@/components/crm-ui';
import { CountUp } from '@/components/count-up';
import { CrmTicker, type TickerItem } from '@/components/crm-ticker';
import { propertyTypeLabel } from '@/lib/crm/mandate';
import { ArrowUpRight, Building2, Check, ClipboardList, Coins } from 'lucide-react';
import { TONE, type Tone } from '@/lib/crm/tone';
import { hideStart } from '../actions';
import { START_HIDDEN_COOKIE, showStart, startSteps } from '@/lib/crm/onboarding';
import { addDaysIso, todayBratislava } from '@/lib/crm/tasks';
import { loadOpenDeadlines } from '@/lib/crm/deadline-load';
import { urgentCount } from '@/lib/crm/deadlines';
import { countByBroker } from '@/lib/crm/unowned';
import { countByReason, describeProblem, isProblem, type InboundProblem } from '@/lib/crm/inbound-errors';
import { Button } from '@/components/ui/button';
import { waitInfo } from '@/lib/crm/waiting';
import { stalledDeals } from '@/lib/crm/pipeline';
import { staleClients, staleLabel, STALE_DAYS, type StaleClient, type StaleTouch } from '@/lib/crm/stale';

export const metadata: Metadata = { title: 'Prehľad' };

const KPI_TONES: Tone[] = ['sky', 'teal', 'amber'];

async function count(q: PromiseLike<{ count: number | null }>): Promise<number> {
  return (await q).count ?? 0;
}

export default async function CrmHome({ searchParams }: { searchParams: Promise<{ narodeniny?: string; rebricek?: string }> }) {
  const sp = await searchParams;
  const bdayTab = sp.narodeniny === 'klienti' ? 'klient' : 'kolega';
  const rankTab = parseRankingKey(sp.rebricek);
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
  const isBroker = me.role === 'broker';
  const today = todayBratislava();
  const staffRole = me.role === 'broker' || me.role === 'admin';
  const BDAY_DAYS = 14;
  const tomorrow = addDaysIso(today, 1);
  const prev = previousMonthRange(today);
  const staleCutoff = addDaysIso(today, -STALE_DAYS);
  const none = Promise.resolve({ data: null });

  // Všetky nezávislé dotazy sa spustia naraz (predtým šli v siedmich kolách za sebou); závislé (poznámky a úlohy klientov, fotky rebríčka) idú až po nich.
  // RLS ukáže každej role len to, čo jej patrí.
  const [values, vals, sold, dueTasks, openDeadlines, nClients, nMandates, nTasks, hiddenCookie, staleRows, stalledRows, freshRows, bdayRes, careerRes, totalRes, mineCount, prodRes, rankRes] = await Promise.all([
    Promise.all(defs.map((d) => count(d.q))),
    supa.from('valuations').select('id, property_type, city_slug, area_m2, created_at').order('created_at', { ascending: false }).limit(4),
    supa.from('mandates').select('id, title, closed_at').eq('status', 'predany').not('closed_at', 'is', null).order('closed_at', { ascending: false }).limit(3),
    // Maklér: čo je dnes na rade a (kým nie je hotové) tri kroky k prvému úžitku.
    isBroker ? supa.from('crm_tasks').select('id, title, due_date', { count: 'exact' }).eq('owner_id', me.id).is('done_at', null).not('due_date', 'is', null).lte('due_date', today).order('due_date').limit(5) : none,
    isBroker ? loadOpenDeadlines(supa, me.id, addDaysIso(today, 4)) : Promise.resolve([]),
    isBroker ? count(supa.from('clients').select('id', head).eq('owner_id', me.id).is('anonymized_at', null).eq('is_placeholder', false)) : Promise.resolve(0),
    isBroker ? count(supa.from('mandates').select('id', head)) : Promise.resolve(0),
    isBroker ? count(supa.from('crm_tasks').select('id', head).eq('owner_id', me.id)) : Promise.resolve(0),
    isBroker ? cookies().then((c) => c.get(START_HIDDEN_COOKIE)?.value === '1') : Promise.resolve(true),
    // Klienti bez kontaktu 21+ dní (poznámka alebo úloha), bez otvorenej úlohy; najviac 200 najstarších klientov makléra.
    isBroker ? supa.from('clients').select('id, full_name, created_at').eq('owner_id', me.id).is('anonymized_at', null).eq('is_placeholder', false).lte('created_at', staleCutoff + 'T23:59:59Z').order('created_at').limit(200) : none,
    // Obchody makléra, ktoré stoja v jednom kroku 14+ dní.
    isBroker ? supa.from('mandates').select('id, title, deal_step_at, updated_at').eq('broker_id', me.id).eq('status', 'aktivny').limit(200) : none,
    // Nové dopyty pridelené maklérovi za posledné 3 dni (čakajú na prvý kontakt).
    isBroker ? supa.from('valuations').select('id, assigned_at, client:clients(full_name)').eq('assigned_to', me.id).eq('status', 'pridelene').gte('assigned_at', new Date(Date.now() - 3 * 86_400_000).toISOString()).order('assigned_at', { ascending: false }).limit(3) : none,
    // Narodeniny kolegov a vlastných klientov (upcoming_birthdays, 0064), karta pozície (career_status, 0065), meniny a počet nehnuteľností (0067).
    // Chyba (migrácia ešte nebeží) kartu len skryje.
    staffRole ? supa.rpc('upcoming_birthdays', { p_days: BDAY_DAYS }) : none,
    staffRole ? supa.rpc('career_status', { p_staff: me.id }) : none,
    staffRole ? supa.rpc('office_active_mandates') : none,
    staffRole ? count(supa.from('mandates').select('id', head).eq('broker_id', me.id).eq('status', 'aktivny').is('anonymized_at', null)) : Promise.resolve(0),
    staffRole ? supa.from('deal_commissions').select('gross, broker_amount').eq('broker_id', me.id).gte('closed_at', prev.from).lt('closed_at', prev.to) : none,
    staffRole ? supa.rpc('broker_ranking', { p_metric: rankTab, p_days: RANKING_DAYS }) : none,
  ]);
  // Nábory zo starého CRM bez majiteľa (0082): maklér vidí svoje, admin počet podľa makléra.
  const unownedRes = staffRole
    ? await supa.from('mandates').select('broker_id, client:clients!inner(is_placeholder)').eq('client.is_placeholder', true).eq('status', 'aktivny').is('anonymized_at', null).limit(1000)
    : null;
  const unowned = ((unownedRes?.data ?? []) as { broker_id: string }[]);
  // Dopyty z kalkulačky, ktoré sa nespracovali (admin): uložené v inbound_events, upozornenie bez automatického opakovania.
  const inboundRes = me.role === 'admin'
    ? await supa.from('inbound_events').select('id, event_id, status, error, received_at, payload').neq('status', 'processed').order('received_at', { ascending: false }).limit(50)
    : null;
  const nowMs = Date.now();
  const inboundProblems = ((inboundRes?.data ?? []) as InboundProblem[]).filter((e) => isProblem(e, nowMs)).map(describeProblem);
  const unownedBrokers = me.role === 'admin' ? countByBroker(unowned.map((r) => ({ ...r, status: 'aktivny' }))) : [];
  const unownedNames = unownedBrokers.length
    ? new Map((((await supa.from('staff').select('id, full_name').in('id', unownedBrokers.map((b) => b.broker_id))).data ?? []) as { id: string; full_name: string }[]).map((x) => [x.id, x.full_name]))
    : new Map<string, string>();
  const cards = defs.map((d, i) => ({ label: d.label, value: values[i]!, href: d.href }));

  // Pás aktivity z reálnych údajov.
  const ticker: TickerItem[] = [
    ...((vals.data ?? []) as { id: string; property_type: string | null; city_slug: string | null; area_m2: number | null; created_at: string }[]).map((v): TickerItem => ({
      id: `v${v.id}`, kind: 'lead', date: v.created_at,
      text: [propertyTypeLabel(v.property_type), v.city_slug, v.area_m2 ? `${v.area_m2} m²` : null].filter(Boolean).join(', '),
    })),
    ...((sold.data ?? []) as { id: string; title: string; closed_at: string }[]).map((m): TickerItem => ({ id: `m${m.id}`, kind: 'sold', date: m.closed_at, text: m.title })),
  ].sort((a, b) => b.date.localeCompare(a.date));

  const dueList = ((dueTasks?.data ?? []) as { id: string; title: string; due_date: string }[]);
  const dueCount = (dueTasks as { count?: number | null } | null)?.count ?? 0;
  const urgent = urgentCount([...openDeadlines], today);

  // Druhé a posledné kolo: poznámky a úlohy klientov (podľa ich id) a podpísané adresy fotiek rebríčka (podľa jeho riadkov).
  const ranking = ((rankRes?.data ?? []) as RankingRow[]);
  const photoPaths = ranking.map((r) => r.photo_path).filter((x): x is string => Boolean(x));
  const staleClientRows = (nClients > 0 ? ((staleRows?.data ?? []) as StaleClient[]) : []);
  const staleIds = staleClientRows.map((x) => x.id);
  const [staleTouches, photoUrls] = await Promise.all([
    staleIds.length > 0
      ? Promise.all([
          supa.from('client_notes').select('client_id, created_at').in('client_id', staleIds).gte('created_at', staleCutoff),
          supa.from('crm_tasks').select('client_id, created_at, done_at').in('client_id', staleIds).or(`done_at.is.null,created_at.gte.${staleCutoff},done_at.gte.${staleCutoff}`),
        ])
      : Promise.resolve(null),
    photoPaths.length ? signedUrls(STAFF_PHOTO_BUCKET, photoPaths) : Promise.resolve(new Map<string, string>()),
  ]);
  let stale: ReturnType<typeof staleClients> = [];
  if (staleTouches) {
    const [notes, tasks] = staleTouches;
    const touches: StaleTouch[] = [
      ...((notes.data ?? []) as { client_id: string; created_at: string }[]).map((n) => ({ client_id: n.client_id, at: n.created_at })),
      ...((tasks.data ?? []) as { client_id: string; created_at: string; done_at: string | null }[]).map((t) => ({ client_id: t.client_id, at: t.done_at ?? t.created_at })),
    ];
    const open = new Set(((tasks.data ?? []) as { client_id: string; done_at: string | null }[]).filter((t) => !t.done_at).map((t) => t.client_id));
    stale = staleClients(staleClientRows, touches, open, today);
  }
  const stalled = isBroker ? stalledDeals(((stalledRows?.data ?? []) as { id: string; title: string; deal_step_at: string | null; updated_at: string }[]), new Date()) : [];
  const freshLeads = isBroker ? ((freshRows?.data ?? []) as unknown as { id: string; assigned_at: string; client: { full_name: string } | { full_name: string }[] | null }[]) : [];
  const primaryRows = Math.min(dueList.length, 3) + (dueCount > 3 ? 1 : 0) + (urgent > 0 ? 1 : 0) + Math.min(freshLeads.length, 2);
  const secondary = [
    ...stalled.map((d) => ({ key: `d${d.id}`, href: `/crm/nabory/${d.id}/`, text: `Obchod stojí: ${d.title}`, hint: `${d.days} dní v kroku` })),
    ...stale.map((r) => ({ key: `c${r.id}`, href: `/crm/klienti/${r.id}/`, text: `Ozvať sa: ${r.full_name}`, hint: staleLabel(r.days) })),
  ].slice(0, Math.max(2, 7 - primaryRows));
  const steps = startSteps({ clients: nClients, mandates: nMandates, tasks: nTasks });
  const birthdays = ((bdayRes?.data ?? []) as Birthday[]);
  const career = (((careerRes?.data ?? []) as CareerStatus[])[0]) ?? null;
  const nameDays = nameDayLine(nameDayFor(today), nameDayFor(tomorrow));
  const photos = new Map(ranking.filter((r) => r.photo_path && photoUrls.get(r.photo_path)).map((r) => [r.staff_id, photoUrls.get(r.photo_path!)!] as const));
  const prod = ((prodRes?.data ?? []) as { gross: number; broker_amount: number }[]);
  const prodGross = prod.reduce((a, r) => a + Number(r.gross), 0);
  const prodNet = prod.reduce((a, r) => a + Number(r.broker_amount), 0);

  return (
    <>
      <CrmTicker items={ticker} />
      <PageTitle lead={`Prihlásený: ${me.fullName}`}>Prehľad</PageTitle>
      {isBroker && showStart(steps, hiddenCookie) && (
        <section aria-labelledby="zaciatok" className="mb-6 rounded-2xl border border-subtle bg-white p-5 shadow-card">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id="zaciatok" className="text-xl font-semibold">Začnite tromi krokmi</h2>
              <p className="mt-1 text-muted">Hotové za pár minút. Ostatné položky menu sa vám odomknú samy, keď ich budete potrebovať. Niečo nefunguje alebo vám nesedí? Vpravo dole je tlačidlo + a v ňom Nahlásiť problém.</p>
            </div>
            <form action={hideStart}><Button type="submit" variant="secondary" size="sm">Skryť</Button></form>
          </div>
          <ol className="mt-4 grid gap-3 md:grid-cols-3">
            {steps.map((st, i) => (
              <li key={st.key} className={'rounded-xl border p-4 ' + (st.done ? 'border-[#16a34a] bg-[#e3f6ea]' : 'border-subtle')}>
                <p className="flex items-center gap-2 font-semibold">
                  <span aria-hidden className={'grid size-7 shrink-0 place-items-center rounded-full text-base ' + (st.done ? 'bg-[#15803d] text-white' : 'bg-green-950 text-white')}>{st.done ? <Check className="size-4" /> : i + 1}</span>
                  {st.title}{st.done && <span className="sr-only"> (hotovo)</span>}
                </p>
                <p className="mt-2 text-muted">{st.hint}</p>
                {!st.done && <Link href={st.href} className="mt-3 inline-flex min-h-11 items-center font-semibold text-green-800 underline underline-offset-2">{st.cta}</Link>}
              </li>
            ))}
          </ol>
        </section>
      )}
      {inboundProblems.length > 0 && (
        <section aria-labelledby="chybne-dopyty" className="mb-6 rounded-2xl border-2 border-danger bg-white p-5 shadow-card">
          <h2 id="chybne-dopyty" className="text-xl font-semibold">{inboundProblems.length} {inboundProblems.length === 1 ? 'dopyt z kalkulačky sa nespracoval' : inboundProblems.length < 5 ? 'dopyty z kalkulačky sa nespracovali' : 'dopytov z kalkulačky sa nespracovalo'}</h2>
          <p className="mt-1 text-muted">Zákazník vyplnil formulár na nacenime.sk, ale do Rozie sa nedostal ako ocenenie. Údaje sú uložené, treba ho kontaktovať ručne a založiť klienta.</p>
          <ul className="mt-2 text-base">
            {countByReason(inboundProblems).map((r) => <li key={r.reason}>{r.count}× {r.reason}</li>)}
          </ul>
          <ul className="mt-3 divide-y divide-subtle text-base">
            {inboundProblems.slice(0, 5).map((p) => (
              <li key={p.id} className="py-2"><span className="font-medium">{p.contact}</span> <span className="text-muted">({new Date(p.receivedAt).toLocaleDateString('sk-SK', { timeZone: 'Europe/Bratislava' })})</span></li>
            ))}
          </ul>
        </section>
      )}
      {unowned.length > 0 && (
        <section aria-labelledby="bez-majitela" className="mb-6 rounded-2xl border-2 border-green-700 bg-green-50 p-5 shadow-card">
          <h2 id="bez-majitela" className="text-xl font-semibold">{unowned.length} {unowned.length === 1 ? 'nehnuteľnosť' : unowned.length < 5 ? 'nehnuteľnosti' : 'nehnuteľností'} bez majiteľa</h2>
          <p className="mt-1 text-muted">Prišli zo starého CRM. Kým nevyberiete klienta, nedá sa k nim vytvoriť zmluva.</p>
          {unownedBrokers.length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-base">
              {unownedBrokers.map((b) => <li key={b.broker_id}><Link className="font-medium text-green-800 underline" href={`/crm/nabory/bez-majitela/?makler=${b.broker_id}`}>{unownedNames.get(b.broker_id) ?? 'Maklér'}: {b.count}</Link></li>)}
            </ul>
          )}
          <Link href="/crm/nabory/bez-majitela/" className="mt-3 inline-flex min-h-11 items-center font-semibold text-green-800 underline underline-offset-2">Doplniť majiteľov</Link>
        </section>
      )}
      {isBroker && (
        <section aria-labelledby="dnes" className="mb-6 rounded-2xl border border-subtle bg-white p-5 shadow-card">
          <h2 id="dnes" className="text-xl font-semibold">Dnes na rade</h2>
          {dueList.length === 0 && urgent === 0 && secondary.length === 0 && freshLeads.length === 0 ? (
            <p className="mt-2 text-muted">Nič nehorí. Úlohy a termíny, ktoré treba riešiť, sa ukážu tu.</p>
          ) : (
            <ul className="mt-3 divide-y divide-subtle">
              {dueList.slice(0, 3).map((t) => (
                <li key={t.id}>
                  <Link href="/crm/ulohy/" className="flex min-h-11 items-center justify-between gap-3 py-2 hover:text-green-800">
                    <span>{t.title}</span>
                    <span className={'shrink-0 ' + (t.due_date < today ? 'font-semibold text-danger' : 'text-muted')}>{t.due_date < today ? 'po termíne' : 'dnes'}</span>
                  </Link>
                </li>
              ))}
              {dueCount > 3 && <li><Link href="/crm/ulohy/" className="flex min-h-11 items-center py-2 font-semibold text-green-800 underline underline-offset-2">Ďalších {dueCount - 3} úloh</Link></li>}
              {urgent > 0 && (
                <li>
                  <Link href="/crm/terminy/" className="flex min-h-11 items-center justify-between gap-3 py-2 hover:text-green-800">
                    <span>Termíny a lehoty, ktoré sa blížia alebo uplynuli</span>
                    <span className="shrink-0 font-semibold text-danger">{urgent}</span>
                  </Link>
                </li>
              )}
              {freshLeads.slice(0, 2).map((v) => {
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
              {/* Menej naliehavé (stojace obchody, klienti bez kontaktu) vyplnia len voľné miesto do 7 riadkov. */}
              {secondary.map((x) => (
                <li key={x.key}>
                  <Link href={x.href} className="flex min-h-11 items-center justify-between gap-3 py-2 hover:text-green-800">
                    <span>{x.text}</span>
                    <span className="shrink-0 text-muted">{x.hint}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      <div className="grid grid-cols-1 gap-x-6 xl:grid-cols-12">
      {staffRole && <CongratsCard name={me.fullName.split(' ')[0] ?? me.fullName} gross={prodGross} net={prodNet} career={career} />}
      {staffRole && totalRes?.data != null && <ListingsPair total={Number(totalRes?.data ?? 0)} mine={mineCount} />}
      {/* Ľavý stĺpec: Narodeniny majú výšku svojho obsahu a chat pod nimi vyplní zvyšok, takže obe strany končia rovnako. Chat sa dotiahne až po hlavnom obsahu (Suspense). */}
      {staffRole && (
        <div className="mb-6 flex flex-col gap-6 xl:col-span-6">
          <BirthdaysCard wrapped items={birthdays} tab={bdayTab} today={today} days={BDAY_DAYS} nameDays={nameDays} />
          <Suspense fallback={<DashboardMessagesSkeleton />}>
            <DashboardMessages supa={supa} me={me} />
          </Suspense>
        </div>
      )}
      {staffRole && <CareerCard career={career} />}
      {staffRole && rankRes?.data != null && <RankingCard rows={ranking} tab={rankTab} photos={photos} days={RANKING_DAYS} baseQuery={bdayTab === 'klient' ? 'narodeniny=klienti&' : ''} />}
      </div>
      <ul className="grid gap-4 sm:grid-cols-3">
        {cards.map((c, i) => {
          const tone: Tone = KPI_TONES[i % KPI_TONES.length]!;
          const Icon = [ClipboardList, Building2, Coins][i % 3]!;
          return (
          <li key={c.label}>
            <Link href={c.href} className="crm-kpi lift group relative block overflow-hidden rounded-2xl border border-subtle bg-white p-5 pt-6 shadow-card hover:border-green-700 hover:shadow-lift">
              <span aria-hidden className={`absolute inset-x-0 top-0 h-1.5 ${TONE[tone].bar}`} />
              <span aria-hidden className={`mb-3 grid size-11 place-items-center rounded-xl ${TONE[tone].tile}`}><Icon className="size-6" /></span>
              <ArrowUpRight aria-hidden className="absolute right-4 top-5 size-5 text-control transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
              <span className="block text-4xl font-semibold"><CountUp value={c.value} /></span>
              <span className="mt-1 block text-muted">{c.label}</span>
            </Link>
          </li>
          );
        })}
      </ul>
      {!staffRole && (
        <div className="mt-6 flex flex-col">
          <Suspense fallback={<DashboardMessagesSkeleton />}>
            <DashboardMessages supa={supa} me={me} />
          </Suspense>
        </div>
      )}
    </>
  );
}
