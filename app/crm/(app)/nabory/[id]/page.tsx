import type { Metadata } from 'next';
import Link from '@/components/crm-link';
import { ViewTransition } from 'react';
import { NAV_SLIDE } from '@/lib/crm/motion';
import { notFound } from 'next/navigation';
import { requireStaff } from '@/lib/crm/session';
import { FINANCING_SK, Flash, PageTitle, STATUS_SK, dateTime, eur, one, mailHref } from '@/components/crm-ui';
import { Button, ButtonLink } from '@/components/ui/button';
import { FilePlus2 } from 'lucide-react';
import { inputStyles } from '@/components/ui/field';
import { PROPERTY_TYPES, TRANSACTIONS, propertyTypeLabel, transactionLabel } from '@/lib/crm/mandate';
import { PreSignCheck } from '@/components/presign-check';
import { contractCheck } from '@/lib/crm/precheck';
import { parseStoredLv } from '@/lib/crm/lv-stored';
import { worksheetFacts } from '@/lib/crm/worksheet-facts';
import { DealTimeline } from '@/components/deal-timeline';
import { OwnersFromLv } from '@/components/owners-from-lv';
import { MandateDataForm } from '@/components/mandate-data-form';
import { MandateDocumentation, type FileRow, type RequestRow } from '@/components/mandate-documentation';
import { clampStep } from '@/lib/crm/deal';
import { WORKSHEETS, isWorksheetKind, progress, type WorksheetData } from '@/lib/crm/worksheets';
import { createListing } from '../../../listing-actions';
import { AdStatusBadge } from '@/components/ad-status';
import type { AdStatus } from '@/lib/crm/ads';
import { VisitNote } from '@/components/visit-note';
import { DealShare } from '@/components/deal-share';
import { SellerReport } from '@/components/seller-report';
import { buildSellerReport } from '@/lib/crm/seller-report';
import { FOLLOW_UP_TITLE } from '@/lib/crm/visit';
import { MandateDeadlines } from '@/components/mandate-deadlines';
import type { DeadlineRow } from '@/lib/crm/deadlines';
import { todayBratislava } from '@/lib/crm/tasks';
import { CaseTerms } from '@/components/case-terms';
import { MandateChannel } from '@/components/mandate-channel';
import { CHANNELS, type ChannelMessage } from '@/lib/crm/channels';
import { caseLabel } from '@/lib/crm/case';
import { brokerSummary, type CommissionRow } from '@/lib/crm/commission';
import { matchesWish, describeWish, type OfferRow, type Wish } from '@/lib/crm/wishes';
import { addMandateNote, closeMandate, handoffMandate, restoreMandate, setFinancingWanted, setMandateClient, setMandateType } from '../../../actions';

export const metadata: Metadata = { title: 'Nábor' };

/** Jediná cesta k zmluvám a dokumentom: zoznam s tlačidlom Vytvoriť pri každom. */
const DocsLink = ({ id }: { id: string }) => (
  <p className="mt-2"><ButtonLink href={`/crm/nabory/${id}/zmluvy/`}><FilePlus2 aria-hidden className="size-5" /> Zmluvy a dokumenty</ButtonLink></p>
);

/** Dnešok v Bratislave (YYYY-MM-DD) pre predvolený dátum podpisu. */
const todayIso = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Bratislava' }).format(new Date());

type Tab = 'pripad' | 'dokumentacia' | 'komunikacia' | 'strany' | 'zhoda' | 'detail';
const TABS: { value: Tab; label: string; icon: string }[] = [
  { value: 'pripad', label: 'Obchodný prípad', icon: 'home' },
  { value: 'dokumentacia', label: 'Dokumentácia', icon: 'folder' },
  { value: 'komunikacia', label: 'Komunikácia', icon: 'chat' },
  { value: 'strany', label: 'Kupujúci / Predávajúci', icon: 'people' },
  { value: 'zhoda', label: 'Zhoda s dopytmi', icon: 'mail' },
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface ClientRow { is_placeholder?: boolean; full_name: string; phone: string | null; email: string | null; address: string | null; birth_date: string | null }
interface Mandate {
  id: string; title: string; status: string; property_type: string | null; transaction: string; address: string | null; parcel_no: string | null; lv_no: string | null; area_m2: number | null;
  client_id: string | null; asking_price: number | null; commission_pct: number | null; financing_status: string; financing_reason: string | null; created_at: string;
  archived_at: string | null; archive_reason: string | null; anonymized_at: string | null; valuation_id: string | null;
  deal_step: number | null; closed_at: string | null; financing_wanted: boolean | null;
  broker_id: string; branch_id: string | null; case_no: number; updated_at: string; cooperation: boolean; cooperation_share: number; tip: boolean; tip_pct: number; tipper_id: string | null;
  client: ClientRow | ClientRow[] | null;
}
interface Doc { template_code: string; requirement: string; title: string | null; template_missing: boolean }
interface Colleague { id: string; full_name: string; branch_name: string | null; availability: string; away_until: string | null }

export default async function MandateDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; chyba?: string; krok?: string; zalozka?: string }> }) {
  const { id } = await params;
  const { ok, chyba, krok, zalozka } = await searchParams;
  const tab: Tab = zalozka === 'detail' ? 'detail' : (TABS.find((t) => t.value === zalozka)?.value ?? 'pripad');
  if (!UUID.test(id)) notFound();
  const { supa, me } = await requireStaff('broker', 'admin');

  // Nábor, jeho termíny (migrácia 0049) a odkaz pre klienta na stav obchodu (0052) idú naraz; kým migrácie nebežia, sekcie sa neukážu.
  const [{ data }, { data: deadlineRows }, { data: shareRows, error: shareError }] = await Promise.all([
    supa
    .from('mandates')
    .select('id, client_id, title, status, property_type, transaction, address, parcel_no, lv_no, area_m2, asking_price, commission_pct, financing_status, financing_reason, created_at, archived_at, archive_reason, anonymized_at, valuation_id, deal_step, closed_at, financing_wanted, broker_id, branch_id, case_no, updated_at, cooperation, cooperation_share, tip, tip_pct, tipper_id, client:clients(full_name, phone, email, address, birth_date, is_placeholder)')
    .eq('id', id)
    .maybeSingle(),
    supa.from('mandate_deadlines').select('id, mandate_id, kind, due_date, label').eq('mandate_id', id).order('due_date').limit(50),
    supa.from('deal_share_links').select('token').eq('mandate_id', id).is('revoked_at', null).gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }).limit(1),
  ]);
  if (!data) notFound();
  const m = data as unknown as Mandate;
  const client = one(m.client);
  const active = m.status === 'aktivny';
  const archived = m.status === 'nedohodnuty';

  // Výber majiteľa pre nábor so zástupným majiteľom (len vtedy sa číta zoznam klientov).
  const ownerChoices: { id: string; full_name: string }[] = client?.is_placeholder && tab === 'strany'
    ? (((await supa.from('clients').select('id, full_name').is('anonymized_at', null).eq('is_placeholder', false).eq('owner_id', m.broker_id).order('full_name').limit(1000)).data ?? []) as { id: string; full_name: string }[])
    : [];

  const shareToken = ((shareRows ?? [])[0] as { token: string } | undefined)?.token ?? null;

  const wsKind = m.property_type === 'chaty' ? 'domy' : m.property_type;
  // Karty záložiek sa čítajú súbežne s obchodným prípadom (nezávisia od neho).
  const detailP = Promise.all([
    supa.rpc('suggest_documents', { p_mandate: id }),
    // Dokumentácia a žiadosti pre právnika (migrácia 0029); kým migrácia nebeží, sekcia sa neukáže.
    supa.from('mandate_files').select('id, kind, original_name, size_bytes, note, uploaded_by, created_at').eq('mandate_id', id).order('created_at', { ascending: false }).limit(100),
    supa.from('legal_requests').select('id, contract_kind, status, instructions, lawyer_note, created_at, updated_at').eq('mandate_id', id).order('created_at', { ascending: false }).limit(20),
    supa.from('mandate_notes').select('id, body, created_at').eq('mandate_id', id).order('created_at', { ascending: false }).limit(100),
    supa.from('financing_notes').select('id, body, created_at').eq('mandate_id', id).order('created_at', { ascending: false }).limit(50),
    active ? supa.rpc('list_colleagues') : Promise.resolve({ data: [] }),
    isWorksheetKind(wsKind)
      ? supa.from('mandate_worksheets').select('data, updated_at').eq('mandate_id', id).eq('kind', wsKind).maybeSingle()
      : Promise.resolve({ data: null }),
    // Postup obchodu (migrácia 0014). Kým migrácia nebeží, detail funguje ďalej, len bez časovej osi.
    supa.from('deal_checks').select('item').eq('mandate_id', id),
    // Inzerát (migrácia 0042); kým migrácia nebeží, sekcia sa neukáže.
    supa.from('crm_listings').select('id, status').eq('mandate_id', id).maybeSingle(),
  ]);
  // Obchodný prípad: maklér, pobočka, zaúčtovaná provízia, podiel makléra, URL z portálu a (na záložke Zhoda) dopyty klientov.
  const [{ data: commissionRow }, { data: brokerCommissions }, { data: brokerRow }, { data: branchRow }, { data: portalRow }, { data: tipperRows }, { data: staffRows }] = await Promise.all([
    supa.from('deal_commissions').select('sale_price, gross, status').eq('mandate_id', id).maybeSingle(),
    supa.from('deal_commissions').select('mandate_id, broker_id, closed_at, sale_price, gross, gci_12m, share, broker_amount, company_amount, status, paid_at, note').eq('broker_id', m.broker_id).limit(1000),
    me.role === 'admin' || m.broker_id === me.id ? supa.from('staff').select('full_name').eq('id', m.broker_id).maybeSingle() : Promise.resolve({ data: null }),
    m.branch_id ? supa.from('branches').select('name').eq('id', m.branch_id).maybeSingle() : Promise.resolve({ data: null }),
    supa.from('crm_listings').select('id, portals:crm_listing_portals(portal, external_url)').eq('mandate_id', id).maybeSingle(),
    supa.from('tippers').select('id, kind, full_name, active').order('full_name'),
    // Kolegov (tipérov z Rozie) pridáva admin; makléri vidia v zozname už pridaných.
    me.role === 'admin' ? supa.from('staff').select('id, full_name').eq('active', true).in('role', ['broker', 'admin']).order('full_name') : Promise.resolve({ data: [] }),
  ]);
  const tippers = ((tipperRows ?? []) as { id: string; kind: string; full_name: string; active: boolean }[])
    .filter((t) => t.active || t.id === m.tipper_id)
    .map((t) => ({ id: t.id, label: `${t.full_name} (${t.kind === 'kolega' ? 'kolega' : 'externý'})${t.active ? '' : ', vypnutý'}` }));
  const tipperColleagues = ((staffRows ?? []) as { id: string; full_name: string }[]).map((c) => ({ id: c.id, name: c.full_name }));
  // Komunikačné kanály (0066): správy sa načítajú len na záložke Komunikácia.
  const channelMessages: Record<string, ChannelMessage[]> = {};
  if (tab === 'komunikacia' && !m.anonymized_at) {
    await Promise.all(CHANNELS.map(async (c) => {
      const { data: rows } = await supa.rpc('list_mandate_messages', { p_mandate: id, p_channel: c.value });
      channelMessages[c.value] = (rows ?? []) as ChannelMessage[];
    }));
  }
  let reportTasks: { title: string; due_date: string | null }[] = [];
  if (tab === 'komunikacia' && !m.anonymized_at) {
    const { data: tRows } = await supa.from('crm_tasks').select('title, due_date').eq('mandate_id', id).is('done_at', null).order('due_date', { ascending: true, nullsFirst: false }).limit(10);
    reportTasks = (tRows ?? []) as { title: string; due_date: string | null }[];
  }
  const portals = ((portalRow as { portals?: { portal: string; external_url: string | null }[] | null } | null)?.portals ?? []);
  const portalUrl = portals.find((p) => p.portal === 'nehnutelnosti')?.external_url ?? null;
  const commission = commissionRow as { sale_price: number | null; gross: number; status: string } | null;
  const brokerShare = brokerSummary((brokerCommissions ?? []) as CommissionRow[]).shareNow;
  const deadlineList = (deadlineRows ?? []) as DeadlineRow[];
  const deadlineOf = (kind: string) => deadlineList.find((d) => d.kind === kind)?.due_date ?? null;

  // Zhoda s dopytmi: kritériá klientov, ktorým táto nehnuteľnosť zodpovedá (len čo vidí prihlásený, RLS).
  let matchedWishes: { id: string; client_id: string; name: string; text: string }[] = [];
  if (tab === 'zhoda') {
    const offer: OfferRow = { id: m.id, title: m.title, transaction: m.transaction, property_type: m.property_type, locality: m.address, price: m.asking_price == null ? null : Number(m.asking_price), price_on_request: m.asking_price == null, area_m2: m.area_m2 == null ? null : Number(m.area_m2), rooms: null };
    const { data: wAll } = await supa.from('client_wishes').select('id, client_id, transaction, property_type, localities, price_min, price_max, area_min, rooms_min, client:clients(full_name)').limit(1000);
    matchedWishes = ((wAll ?? []) as unknown as (Wish & { client_id: string; client: { full_name: string } | { full_name: string }[] | null })[])
      .filter((w) => w.client_id !== undefined && matchesWish(w, offer))
      .map((w) => ({ id: w.id, client_id: w.client_id, name: one(w.client)?.full_name ?? 'Klient', text: describeWish(w) }));
  }

  const [{ data: docs }, { data: fileRows }, { data: legalRows }, { data: notes }, { data: fnotes }, { data: colleagues }, { data: ws }, { data: checks, error: dealError }, { data: adRow, error: adError }] = await detailP;
  const listing = adRow as { id: string; status: AdStatus } | null;
  const financingWanted = m.financing_wanted === true;
  const canFlagFinancing = !m.anonymized_at && (active || me.role === 'admin');
  const closedAt = m.status === 'predany' ? m.closed_at : null;
  const dealReady = !dealError;
  const current = clampStep(m.deal_step ?? 1);
  const view = krok ? clampStep(krok) : current;
  const doneChecks = new Set(((checks ?? []) as { item: string }[]).map((c) => c.item));
  const sheet = isWorksheetKind(wsKind) ? WORKSHEETS[wsKind] : null;
  const wsRow = ws as { data: WorksheetData; updated_at: string } | null;
  const wsProgress = sheet ? progress(sheet.kind, wsRow?.data) : null;
  const documents = (docs ?? []) as Doc[];

  // Kontrola pred podpisom (len predaj, aktívny nábor): údaje z náboru, LV, vlastníkov a pracovného listu.
  let preCheck: ReturnType<typeof contractCheck> | null = null;
  if (tab === 'pripad' && active && m.transaction === 'predaj' && !m.anonymized_at) {
    const [{ data: lvRow }, { data: ownerRows }, { data: wsRows }] = await Promise.all([
      supa.from('mandate_lv').select('data').eq('mandate_id', id).maybeSingle(),
      supa.from('mandate_owners').select('share, address, birth_date, is_client').eq('mandate_id', id).order('position'),
      supa.from('mandate_worksheets').select('data').eq('mandate_id', id),
    ]);
    const owners = (ownerRows ?? []) as { share: string | null; address: string | null; birth_date: string | null; is_client: boolean }[];
    const own = owners.find((o) => o.is_client);
    const wf = worksheetFacts((wsRows ?? []) as { data?: unknown }[]);
    preCheck = contractCheck({
      kind: m.property_type,
      client: client ? { name: client.full_name, address: client.address ?? own?.address ?? null, birthDate: client.birth_date ?? own?.birth_date ?? null, phone: client.phone, email: client.email } : null,
      mandate: { lvNo: m.lv_no, parcelNo: m.parcel_no, areaM2: m.area_m2 == null ? null : Number(m.area_m2), price: m.asking_price == null ? null : Number(m.asking_price) },
      lv: parseStoredLv((lvRow as { data?: unknown } | null)?.data ?? null),
      owners: owners.map((o) => ({ share: o.share, address: o.address, birthDate: o.birth_date })),
      worksheet: { street: wf.street, number: wf.number, area: wf.area },
      now: new Date(),
    });
  }
  const mates = ((colleagues ?? []) as Colleague[]).filter((k) => k.availability === 'available');

  return (
    <ViewTransition {...NAV_SLIDE}>
    <div>
      <ViewTransition name={`nabor-${m.id}`} share="crm-morph" default="none">
        <div>
          <PageTitle lead={<>ID: <strong>{caseLabel(m.case_no)}</strong> · {STATUS_SK[m.status] ?? m.status} · vytvorený {dateTime(m.created_at)}</>}>{tab === 'detail' ? `Detail nehnuteľnosti: ${m.title}` : `Obchodný prípad: ${m.title}`}</PageTitle>
        </div>
      </ViewTransition>
      <nav aria-label="Záložky nehnuteľnosti" className="scroll-hint -mx-4 mb-5 flex flex-nowrap items-center gap-2 overflow-x-auto px-4 [--hint-bg:var(--color-surface)] lg:mx-0 lg:flex-wrap lg:px-0 [&_a]:shrink-0 [&_a]:whitespace-nowrap">
        {TABS.map((t) => (
          <Link key={t.value} href={t.value === 'pripad' ? `/crm/nabory/${m.id}/` : `/crm/nabory/${m.id}/?zalozka=${t.value}`} aria-current={tab === t.value ? 'page' : undefined}
            className={'inline-flex min-h-11 items-center rounded-xl px-4 font-semibold ' + (tab === t.value ? 'bg-green-950 text-white shadow-card' : 'text-green-950 hover:bg-green-50')}>{t.label}</Link>
        ))}
        <span className="ml-auto flex shrink-0 gap-2 lg:flex-wrap">
          <Link href={`/crm/nabory/${m.id}/?zalozka=detail`} aria-current={tab === 'detail' ? 'page' : undefined}
            className={'inline-flex min-h-11 items-center rounded-xl border-2 border-green-950 px-4 font-semibold ' + (tab === 'detail' ? 'bg-green-950 text-white' : 'hover:bg-green-50')}>Detail nehnuteľnosti</Link>
          <Link href="/crm/nabory/" transitionTypes={['nav-back']} className="inline-flex min-h-11 items-center rounded-xl border border-control bg-white px-4 font-medium hover:bg-green-50">← Späť na zoznam</Link>
        </span>
      </nav>
      <Flash ok={ok} error={chyba} />
      {active && !m.anonymized_at && (
        <div className="mb-4 flex flex-wrap items-center gap-x-3 no-print">
          <DocsLink id={m.id} />
          <p className="mt-2"><ButtonLink href={`/crm/kalendar/?obhliadka=1&nabor=${m.id}${m.client_id ? `&klient=${m.client_id}` : ''}`} variant="secondary">Naplánovať obhliadku</ButtonLink></p>
        </div>
      )}

      {tab === 'pripad' && !m.anonymized_at && (active || me.role === 'admin') && m.client_id && client && !client.is_placeholder && !(client.address ?? '').trim() && (
        <p role="note" className="mb-4 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-base">
          <strong>Klient nemá vyplnenú adresu.</strong> Bez nej sa pri uzavretí obchodu nedá vystaviť faktúra za províziu a v zmluvách ostane prázdne miesto.{' '}
          <Link href={`/crm/klienti/${m.client_id}/upravit/`} className="font-semibold text-green-700 underline">Doplniť adresu klienta</Link>
        </p>
      )}

      {tab === 'pripad' && active && !m.anonymized_at && sheet && wsProgress && wsProgress.filled < wsProgress.total && (
        <section className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-subtle bg-white p-4 shadow-card" aria-labelledby="pracovny-list-hore">
          <div>
            <h2 id="pracovny-list-hore" className="text-lg font-semibold">{sheet.title}</h2>
            <p className="text-muted">{wsRow ? `Vyplnené ${wsProgress.filled} z ${wsProgress.total} polí.` : 'Zatiaľ nevyplnený. Údaje z neho idú do zmlúv a do inzerátu.'}</p>
          </div>
          <ButtonLink href={`/crm/nabory/${id}/pracovny-list/`} variant="secondary">{wsRow ? 'Doplniť pracovný list' : 'Vyplniť pracovný list'}</ButtonLink>
        </section>
      )}

      {tab === 'pripad' && !m.anonymized_at && (
        <CaseTerms d={{
          mandateId: m.id, brokerName: (brokerRow as { full_name: string } | null)?.full_name ?? null, branchName: (branchRow as { name: string } | null)?.name ?? null, share: brokerShare,
          cooperation: m.cooperation, cooperationShare: Number(m.cooperation_share), tip: m.tip, tipPct: Number(m.tip_pct), tipperId: m.tipper_id, tippers, colleagues: tipperColleagues,
          salePrice: commission?.sale_price == null ? (m.asking_price == null ? null : Number(m.asking_price)) : Number(commission.sale_price),
          gross: commission ? Number(commission.gross) : null,
          portalUrl, listingId: listing?.id ?? null, canEdit: active || me.role === 'admin', canBook: me.role === 'admin',
          commissionPaid: commission?.status === 'vyplatena', closed: m.status === 'predany', canDates: active, canPortal: active || me.role === 'admin', deadlineKinds: { rezervacia: deadlineOf('rezervacia'), sprostredkovanie: deadlineOf('sprostredkovanie') },
        }} />
      )}
      {tab === 'pripad' && !m.anonymized_at && (active || me.role === 'admin') && (
        <section className="mb-6 rounded-2xl border border-subtle bg-white p-4 shadow-card" aria-labelledby="cena-udaje">
          <h2 id="cena-udaje" className="text-lg font-semibold">Cena, provízia a údaje nehnuteľnosti</h2>
          <p className="text-base text-muted">Predajná cena a dohodnuté % provízie sa ukladajú do údajov náboru, rovnako ako v Detaile nehnuteľnosti.</p>
          <MandateDataForm id={id} saved={{
            title: m.title, address: m.address ?? '', parcel_no: m.parcel_no ?? '', lv_no: m.lv_no ?? '',
            area_m2: m.area_m2 == null ? '' : String(m.area_m2), asking_price: m.asking_price == null ? '' : String(m.asking_price),
            commission_pct: m.commission_pct == null ? '' : String(m.commission_pct),
          }} />
        </section>
      )}
      {tab === 'pripad' && (
<>
      {preCheck && <PreSignCheck items={preCheck} />}
      {dealReady && m.status !== 'nedohodnuty' && !m.anonymized_at && (
        <DealTimeline
          id={m.id} current={current} view={view} done={doneChecks} editable={active} mandatePath={`/crm/nabory/${m.id}/`}
          firstStepExtra={active ? <><DocsLink id={m.id} /><OwnersFromLv id={m.id} /></> : undefined}
          stepExtras={active && m.transaction === 'predaj' ? { 2: <DocsLink id={m.id} />, 4: <DocsLink id={m.id} />, 6: <DocsLink id={m.id} /> } : undefined}
          closedAt={closedAt} canReopen={me.role === 'admin'}
        />
      )}

</>
)}

{tab === 'strany' && (
<>
      <section className="mb-6 rounded-2xl border border-subtle bg-white p-4 shadow-card" aria-labelledby="klient">
        <h2 id="klient" className="text-lg font-semibold">Klient</h2>
        {client ? (
          <p className="mt-1">
            <strong>{client.full_name}</strong>
            {client.phone && <> · <a className="text-green-700 underline" href={`tel:${client.phone.replace(/\s/g, '')}`}>{client.phone}</a></>}
            {client.email && <> · <a className="text-green-700 underline" href={mailHref(client.email)}>{client.email}</a></>}
          </p>
        ) : <p className="mt-1 text-muted">Údaje klienta nie sú dostupné.</p>}
        {client?.is_placeholder && (
          <form action={setMandateClient} className="mt-3 rounded-xl border border-subtle bg-surface p-3">
            <p className="text-base">Majiteľ tejto nehnuteľnosti zo starého CRM nie je známy. Vyberte skutočného klienta, inak sa nedá vytvoriť zmluva ani dokument.</p>
            <input type="hidden" name="id" value={m.id} />
            <label className="mt-2 block text-base font-medium" htmlFor="owner-client">Klient (majiteľ)</label>
            <select id="owner-client" name="client" required className="mt-1 block w-full max-w-md rounded-xl border border-subtle bg-white px-3 py-2 text-base">
              <option value="">Vyberte klienta…</option>
              {ownerChoices.map((c) => <option key={c.id} value={c.id}>{c.full_name}</option>)}
            </select>
            <Button type="submit" variant="secondary" className="mt-2">Zmeniť majiteľa</Button>
            <p className="mt-2 text-base text-muted">Klient ešte nie je v zozname? Najprv ho <Link href={`/crm/klienti/novy/?nabor=${m.id}&vrat=detail`} className="text-green-700 underline">pridajte</Link>.</p>
          </form>
        )}
        <p className="mt-2 text-base text-muted">Financovanie: {FINANCING_SK[m.financing_status] ?? m.financing_status}{m.financing_reason ? ` (${m.financing_reason})` : ''}</p>
        <div className={`mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 ${financingWanted ? 'border-green-700 bg-green-50' : 'border-subtle'}`}>
          <p className="text-base">
            {financingWanted ? <><strong>Klient chce financovanie cez nás.</strong> Financie to vidia zvýraznené.</> : 'Klient zatiaľ nechce financovanie cez nás.'}
          </p>
          {canFlagFinancing && (
            <form action={setFinancingWanted}>
              <input type="hidden" name="id" value={m.id} />
              <input type="hidden" name="wanted" value={financingWanted ? '0' : '1'} />
              <Button type="submit" variant="secondary">{financingWanted ? 'Zrušiť' : 'Chce financovanie cez nás'}</Button>
            </form>
          )}
        </div>
        {m.valuation_id && <p className="mt-1 text-base"><Link className="text-green-700 underline" href={`/crm/ocenenia/${m.valuation_id}/`}>Pôvodné ocenenie</Link></p>}
      </section>

</>
)}

{tab === 'detail' && (
<>
      {sheet && wsProgress && !m.anonymized_at && (
        <section className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-green-950 bg-white p-4 shadow-card" aria-labelledby="pracovny-list">
          <div>
            <h2 id="pracovny-list" className="text-lg font-semibold">{sheet.title}</h2>
            <p className="text-muted">{wsRow ? `Vyplnené ${wsProgress.filled} z ${wsProgress.total} polí · uložené ${dateTime(wsRow.updated_at)}` : 'Zatiaľ nevyplnený.'}</p>
          </div>
          <ButtonLink href={`/crm/nabory/${id}/pracovny-list/`}>{wsRow ? 'Otvoriť pracovný list' : 'Vyplniť pracovný list'}</ButtonLink>
        </section>
      )}

      {!adError && !m.anonymized_at && (listing || active) && (
        <section className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-subtle bg-white p-4 shadow-card" aria-labelledby="inzerat">
          <div>
            <h2 id="inzerat" className="flex flex-wrap items-center gap-2 text-lg font-semibold">Inzerát {listing && <AdStatusBadge status={listing.status} />}</h2>
            <p className="text-muted">{listing ? 'Popis, fotky a zverejnenie na portáloch.' : 'Údaje sa prevezmú z náboru, doplníte popis a fotky.'}</p>
          </div>
          {listing ? <ButtonLink href={`/crm/inzeraty/${listing.id}/`} variant="secondary">Otvoriť inzerát</ButtonLink> : (
            <form action={createListing}><input type="hidden" name="mandate" value={m.id} /><Button type="submit" variant="secondary">Vytvoriť inzerát</Button></form>
          )}
        </section>
      )}

</>
)}

{tab === 'pripad' && (
<>
      {archived && (
        <section className="mb-6 rounded-2xl border-2 border-warning bg-warning-bg p-4" aria-labelledby="archiv">
          <h2 id="archiv" className="text-lg font-semibold">Nábor je v archíve</h2>
          <p>Nedohodnuté {dateTime(m.archived_at)}{m.archive_reason ? `, dôvod: ${m.archive_reason}` : ''}. Kontakt a popis nehnuteľnosti ostávajú 24 mesiacov, potom sa anonymizujú.</p>
          {m.anonymized_at ? (
            <p className="mt-2 font-medium">Nábor je už anonymizovaný a obnoviť sa nedá.</p>
          ) : (
            <form action={restoreMandate} className="mt-3"><input type="hidden" name="id" value={id} /><Button type="submit">Obnoviť nábor</Button></form>
          )}
        </section>
      )}

</>
)}

{tab === 'detail' && (
<>
      {!m.anonymized_at && !active && me.role !== 'admin' && (
        <section className="mb-6 rounded-2xl border border-subtle bg-white p-4 shadow-card" aria-labelledby="udaje">
          <h2 id="udaje" className="text-lg font-semibold">Údaje náboru</h2>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2">
            {([
              ['Adresa', m.address], ['Parcela', m.parcel_no], ['List vlastníctva', m.lv_no],
              ['Výmera (m²)', m.area_m2 == null ? null : new Intl.NumberFormat('sk-SK').format(Number(m.area_m2))],
              ['Predajná cena', m.asking_price == null ? null : eur(Number(m.asking_price))],
              ['Provízia', m.commission_pct == null ? null : `${new Intl.NumberFormat('sk-SK').format(Number(m.commission_pct))} %`],
            ] as const).map(([k, v]) => (
              <div key={k}><dt className="text-base text-muted">{k}</dt><dd>{v || '–'}</dd></div>
            ))}
          </dl>
          <p className="mt-3 text-base text-muted">{m.status === 'predany' ? 'Obchod je uzavretý, údaje mení už len admin.' : 'Údaje sa dajú meniť po obnovení náboru.'}</p>
        </section>
      )}

      {!m.anonymized_at && (active || me.role === 'admin') && (
        <section className="mb-6 rounded-2xl border border-subtle bg-white p-4 shadow-card" aria-labelledby="udaje">
          <h2 id="udaje" className="text-lg font-semibold">Údaje náboru</h2>
          <MandateDataForm id={id} saved={{
            title: m.title, address: m.address ?? '', parcel_no: m.parcel_no ?? '', lv_no: m.lv_no ?? '',
            area_m2: m.area_m2 == null ? '' : String(m.area_m2), asking_price: m.asking_price == null ? '' : String(m.asking_price),
            commission_pct: m.commission_pct == null ? '' : String(m.commission_pct),
          }} />
        </section>
      )}

</>
)}

{tab === 'dokumentacia' && (
<>
      <section className="mb-6 rounded-2xl border border-subtle bg-white p-4 shadow-card" aria-labelledby="dokumenty">
        <h2 id="dokumenty" className="text-lg font-semibold">Dokumenty k náboru</h2>
        <p className="mt-1 text-muted">Podľa typu: <strong>{propertyTypeLabel(m.property_type)}</strong>, {transactionLabel(m.transaction).toLowerCase()}.</p>
        {active && (
          <form action={setMandateType} className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <input type="hidden" name="id" value={id} />
            <div><label htmlFor="property_type" className="mb-1.5 block text-base font-medium">Typ nehnuteľnosti</label>
              <select id="property_type" name="property_type" required defaultValue={PROPERTY_TYPES.some((t) => t.value === m.property_type) ? m.property_type ?? '' : ''} className={inputStyles}>
                <option value="" disabled>Vyberte typ</option>
                {PROPERTY_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select></div>
            <div><label htmlFor="transaction" className="mb-1.5 block text-base font-medium">Transakcia</label>
              <select id="transaction" name="transaction" required defaultValue={m.transaction} className={inputStyles}>
                {TRANSACTIONS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select></div>
            <Button type="submit" variant="secondary">Zmeniť typ</Button>
          </form>
        )}
        {documents.length > 0 && !m.anonymized_at && (
          <>
          <p className="mt-3"><Link href={`/crm/doklady/${m.id}/`} className="font-semibold text-green-700 underline-offset-4 hover:underline">Kontrola dokladov: čo je prijaté a čo chýba →</Link></p>
          <p className="mt-1"><Link href={`/crm/aml/${m.id}/`} className="font-semibold text-green-700 underline-offset-4 hover:underline">AML / KYC: dotazník a overenie totožnosti →</Link></p>
          </>
        )}
        {m.valuation_id && me.role === 'broker' && <p className="mt-3"><Link href={`/crm/ocenenia/${m.valuation_id}/podklad/`} className="font-semibold text-green-700 underline-offset-4 hover:underline">Podklad na získanie náboru (PDF pre majiteľa) →</Link></p>}
        <p className="mt-3"><Link href={`/crm/sablony/?typ=${encodeURIComponent(m.property_type ?? '')}&transakcia=${encodeURIComponent(m.transaction ?? 'predaj')}#povinne`} className="font-semibold text-green-700 underline-offset-4 hover:underline">Povinné a odporúčané vzory dokumentov pre tento nábor →</Link></p>
        {active && !m.anonymized_at && <p className="mt-3"><Link href={`/crm/nabory/${m.id}/zmluvy/`} className="font-semibold text-green-700 underline-offset-4 hover:underline">Generátor zmlúv: všetky dokumenty na jednom mieste →</Link></p>}
        {!m.anonymized_at && <p className="mt-2 text-base text-muted">LV nahraté nižšie v Dokumentácii sa po nahratí prečíta v prehliadači: údaje o nehnuteľnosti sa uložia do zmlúv, vlastníci len so súhlasom klienta. Zmluvy z LV sa generujú v časti <Link href="?krok=1#obchod" className="text-green-700 underline">Obchod, krok 1</Link>.</p>}
      </section>

      {!m.anonymized_at && fileRows != null && (
        <MandateDocumentation
          mandateId={m.id} me={me.id} names={new Map()} files={(fileRows ?? []) as FileRow[]} requests={(legalRows ?? []) as RequestRow[]}
          canEdit={active || (me.role === 'admin' && m.status === 'predany')}
        />
      )}

</>
)}

{tab === 'pripad' && (
<>
      {deadlineRows != null && !m.anonymized_at && <MandateDeadlines mandateId={m.id} deadlines={deadlineRows as DeadlineRow[]} today={todayBratislava()} canEdit={active} />}

</>
)}

{tab === 'komunikacia' && (
<>
      {!shareError && !m.anonymized_at && (active || shareToken) && <DealShare mandateId={m.id} token={shareToken} canCreate={active} />}
      {!m.anonymized_at && CHANNELS.map((c) => (
        <div key={c.value} id={`kanal-${c.value}`} className="scroll-mt-24">
          <MandateChannel mandateId={m.id} channel={c.value} title={c.label} hint={c.hint} messages={channelMessages[c.value] ?? []} back={`/crm/nabory/${m.id}/?zalozka=komunikacia`} />
        </div>
      ))}
      {active && !m.anonymized_at && (() => {
        const rep = buildSellerReport({
          clientName: client?.full_name ?? null, brokerName: me.fullName, title: m.title, address: m.address, askingPrice: m.asking_price == null ? null : Number(m.asking_price), listedSince: m.created_at,
          notes: (notes ?? []) as { body: string; created_at: string }[], tasks: reportTasks.filter((t) => t.title !== FOLLOW_UP_TITLE),
        });
        return <SellerReport mandateId={m.id} subject={rep.subject} draft={rep.text} clientEmail={client?.email} clientPhone={client?.phone} />;
      })()}
      {active && !m.anonymized_at && <VisitNote mandateId={m.id} today={todayBratislava()} clientPhone={client?.phone} clientEmail={client?.email} />}

      <section className="mb-6 rounded-2xl border border-subtle bg-white p-4 shadow-card" aria-labelledby="poznamky">
        <h2 id="poznamky" className="text-lg font-semibold">Poznámky</h2>
        {!m.anonymized_at && (
          <form action={addMandateNote} className="mt-3 space-y-3">
            <input type="hidden" name="id" value={id} />
            <label htmlFor="body" className="block text-base font-medium">Nová poznámka</label>
            <textarea id="body" name="body" rows={3} required maxLength={2000} className={inputStyles} />
            <Button type="submit" variant="secondary">Pridať poznámku</Button>
          </form>
        )}
        {((notes ?? []) as { id: string; body: string; created_at: string }[]).length > 0 && (
          <ul className="mt-4 space-y-2">
            {((notes ?? []) as { id: string; body: string; created_at: string }[]).map((n) => (
              <li key={n.id} className="rounded-xl bg-surface px-3 py-2"><span className="block text-base text-muted">{dateTime(n.created_at)}</span><span className="whitespace-pre-wrap">{n.body}</span></li>
            ))}
          </ul>
        )}
        {((fnotes ?? []) as { id: string; body: string; created_at: string }[]).length > 0 && (
          <>
            <h3 className="mt-5 font-semibold">Poznámky k financovaniu</h3>
            <ul className="mt-2 space-y-2">
              {((fnotes ?? []) as { id: string; body: string; created_at: string }[]).map((n) => (
                <li key={n.id} className="rounded-xl bg-info-bg px-3 py-2"><span className="block text-base text-muted">{dateTime(n.created_at)}</span><span className="whitespace-pre-wrap">{n.body}</span></li>
              ))}
            </ul>
          </>
        )}
      </section>

</>
)}

{tab === 'pripad' && active && (
<>
      {active && (
        <>
          <section className="mb-6 rounded-2xl border border-subtle bg-white p-4 shadow-card" aria-labelledby="odovzdat">
            <h2 id="odovzdat" className="text-lg font-semibold">Odovzdať kolegovi</h2>
            <p className="text-base text-muted">Dovolenka, PN alebo nábor nezvládnete. Klient, poznámky a dokumenty idú s náborom.</p>
            {mates.length === 0 ? <p className="mt-2 text-muted">Momentálne nie je k dispozícii žiadny kolega.</p> : (
              <form action={handoffMandate} className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                <input type="hidden" name="id" value={id} />
                <div><label htmlFor="to" className="mb-1.5 block text-base font-medium">Kolega</label>
                  <select id="to" name="to" required defaultValue="" className={inputStyles}>
                    <option value="" disabled>Vyberte kolegu</option>
                    {mates.map((k) => <option key={k.id} value={k.id}>{k.full_name}{k.branch_name ? ` (${k.branch_name})` : ''}</option>)}
                  </select></div>
                <div><label htmlFor="note" className="mb-1.5 block text-base font-medium">Dôvod (nepovinné)</label><input id="note" name="note" maxLength={300} className={inputStyles} /></div>
                <Button type="submit" variant="secondary">Odovzdať</Button>
              </form>
            )}
          </section>
          <section className="mb-6 rounded-2xl border border-subtle bg-white p-4 shadow-card" aria-labelledby="nedohodli">
            <h2 id="nedohodli" className="text-lg font-semibold">Nedohodli sme sa</h2>
            <p className="text-base text-muted">Nábor pôjde do archívu. Meno, kontakt a popis nehnuteľnosti ostanú 24 mesiacov, rozpracované dokumenty sa zmažú. Dá sa obnoviť.</p>
            <form action={closeMandate} className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
              <input type="hidden" name="id" value={id} />
              <div><label htmlFor="reason" className="mb-1.5 block text-base font-medium">Dôvod</label><input id="reason" name="reason" required maxLength={300} className={inputStyles} /></div>
              <Button type="submit" variant="secondary">Uzavrieť nábor</Button>
            </form>
          </section>
        </>
      )}
</>
)}

      {tab === 'zhoda' && (
        <section className="mb-6 rounded-2xl border border-subtle bg-white p-4 shadow-card" aria-labelledby="zhoda">
          <h2 id="zhoda" className="text-lg font-semibold">Zhoda s dopytmi</h2>
          <p className="mt-1 text-muted">Klienti, ktorých dopyt zodpovedá tejto nehnuteľnosti (typ, transakcia, lokalita, cena, plocha).</p>
          {matchedWishes.length === 0 ? <p className="mt-3 text-muted">Zatiaľ žiadny dopyt nezodpovedá.</p> : (
            <ul className="mt-3 space-y-2">
              {matchedWishes.map((w) => (
                <li key={w.id} className="rounded-xl bg-surface px-3 py-2"><Link href={`/crm/klienti/${w.client_id}/`} className="font-semibold text-green-700 underline-offset-4 hover:underline">{w.name}</Link><span className="block text-muted">{w.text}</span></li>
              ))}
            </ul>
          )}
          <p className="mt-3"><Link href="/crm/dopyty/" className="text-green-700 underline">Všetky dopyty</Link></p>
        </section>
      )}

      {me.role === 'admin' && <p className="text-base text-muted">Pozeráte ako admin.</p>}
    </div>
    </ViewTransition>
  );
}
