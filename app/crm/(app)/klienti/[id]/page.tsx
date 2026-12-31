import type { Metadata } from 'next';
import Link from '@/components/crm-link';
import { notFound } from 'next/navigation';
import { requireStaff } from '@/lib/crm/session';
import { Flash, PageTitle, dateTime } from '@/components/crm-ui';
import { Button, ButtonLink } from '@/components/ui/button';
import { inputStyles } from '@/components/ui/field';
import { clientDisplayName, clientSource } from '@/lib/crm/clients';
import { addClientNote, assignClient, deleteClientNote, deleteClientWish, saveClientWish, sendOfferSelection } from '@/app/crm/actions';
import { describeWish, matchOffers, type OfferRow, type Wish } from '@/lib/crm/wishes';
import { PROPERTY_TYPES } from '@/lib/crm/mandate';
import { eur } from '@/components/crm-ui';
import { CallNote } from '@/components/call-note';
import { QuickMessage } from '@/components/quick-message';
import { todayBratislava } from '@/lib/crm/tasks';

export const metadata: Metadata = { title: 'Klient' };
export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface ClientRow {
  id: string; full_name: string; phone: string | null; email: string | null; address: string | null; owner_id: string | null; source: string;
  is_company: boolean | null; company_name: string | null; created_at: string; anonymized_at: string | null; gdpr_purpose_financing: boolean;
}
interface MandateRow { id: string; title: string; status: string; transaction: string; created_at: string; address: string | null }
interface InquiryRow { id: string; status: string; state_label: string | null; categories: string[]; broker_id: string | null; created_at: string }
interface NoteRow { id: string; author_id: string | null; body: string; created_at: string }

const CATEGORY: Record<string, string> = { byty: 'Byty', domy: 'Domy', pozemky: 'Pozemky', komercnepriestory: 'Komerčné priestory', stavby: 'Stavby' };
const STATUS: Record<string, string> = { aktivny: 'Aktívny', predany: 'Uzavretý', nedohodnuty: 'Nedohodnutý', archiv: 'Archív' };

export default async function ClientDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; chyba?: string }> }) {
  const { id } = await params;
  const { ok, chyba } = await searchParams;
  if (!UUID.test(id)) notFound();
  const { supa, me } = await requireStaff('broker', 'admin');
  const isAdmin = me.role === 'admin';
  const { data: c } = await supa
    .from('clients')
    .select('id, full_name, phone, email, address, owner_id, source, is_company, company_name, created_at, anonymized_at, gdpr_purpose_financing')
    .eq('id', id).maybeSingle();
  if (!c) notFound();
  const client = c as ClientRow;
  const [{ data: mData }, { data: nData }, { data: staffData }, { data: iData }, { data: wData }] = await Promise.all([
    supa.from('mandates').select('id, title, status, transaction, created_at, address').eq('client_id', id).order('created_at', { ascending: false }).limit(50),
    supa.from('client_notes').select('id, author_id, body, created_at').eq('client_id', id).order('created_at', { ascending: false }).limit(100),
    supa.from('staff').select('id, full_name, role, active').limit(500),
    supa.from('buyer_inquiries').select('id, status, state_label, categories, broker_id, created_at').eq('client_id', id).order('created_at', { ascending: false }).limit(50),
    supa.from('client_wishes').select('id, transaction, property_type, localities, price_min, price_max, area_min, rooms_min').eq('client_id', id).order('created_at', { ascending: true }).limit(10),
  ]);
  const wishes = (wData ?? []) as Wish[];
  const { data: oData } = wishes.length > 0
    ? await supa.from('crm_listings').select('id, title, transaction, property_type, locality, price, price_on_request, area_m2, rooms').eq('status', 'aktivny').limit(1000)
    : { data: [] };
  const { data: sData } = wishes.length > 0 ? await supa.from('client_offer_sends').select('listing_id, sent_at').eq('client_id', id).limit(500) : { data: [] };
  const sentAt = new Map(((sData ?? []) as { listing_id: string; sent_at: string }[]).map((r) => [r.listing_id, r.sent_at]));
  const offers = matchOffers(wishes, (oData ?? []) as OfferRow[], 20, new Set(sentAt.keys()));
  const hasNew = offers.some((o) => !sentAt.has(o.id));
  const inquiries = (iData ?? []) as InquiryRow[];
  const mandates = (mData ?? []) as MandateRow[];
  const mandateAddress = mandates.find((m) => m.status === 'aktivny' && m.address)?.address ?? null;
  const notes = (nData ?? []) as NoteRow[];
  const staff = ((staffData ?? []) as { id: string; full_name: string; role: string; active: boolean }[]);
  const names = new Map(staff.map((s) => [s.id, s.full_name]));
  const owners = staff.filter((s) => s.active && (s.role === 'broker' || s.role === 'admin'));
  const anonymized = Boolean(client.anonymized_at);
  const canNote = !anonymized && (isAdmin || client.owner_id === me.id);

  return (
    <>
      <p className="mb-2"><Link href="/crm/klienti/" className="text-green-700 underline">← Klienti</Link></p>
      <PageTitle lead={clientSource(client.source) + ', zapísaný ' + dateTime(client.created_at)}>{clientDisplayName(client)}</PageTitle>
      <Flash ok={ok} error={chyba} />
      {!anonymized && (isAdmin || client.owner_id === me.id) && (
        <p className="mb-4 flex flex-wrap gap-2">
          <Link href={`/crm/klienti/${client.id}/upravit/`} className="inline-flex min-h-11 items-center rounded-xl border-2 border-green-950 bg-white px-4 font-semibold hover:bg-green-50">Upraviť klienta</Link>
          <Link href={`/crm/klienti/${client.id}/upravit/#odstranit`} className="inline-flex min-h-11 items-center rounded-xl border border-control bg-white px-4 font-medium hover:bg-green-50">Odstrániť</Link>
        </p>
      )}

      <section className="mb-6 rounded-2xl border border-subtle bg-white p-4 shadow-card" aria-labelledby="kontakt">
        <h2 id="kontakt" className="mb-2 text-xl font-semibold">Kontakt</h2>
        <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
          <div><dt className="text-muted">Telefón</dt><dd>{client.phone ? <a className="underline" href={`tel:${client.phone.replace(/[^+\d]/g, '')}`}>{client.phone}</a> : '–'}</dd></div>
          <div><dt className="text-muted">E-mail</dt><dd>{client.email ? <a className="underline" href={`mailto:${client.email}`}>{client.email}</a> : '–'}</dd></div>
          <div className="sm:col-span-2"><dt className="text-muted">Adresa</dt><dd>{client.address ?? '–'}</dd></div>
          <div><dt className="text-muted">Majiteľ</dt><dd>{client.owner_id ? names.get(client.owner_id) ?? 'Maklér' : <span className="font-semibold text-warning">Nepridelený</span>}</dd></div>
          <div><dt className="text-muted">Súhlas so sprostredkovaním financovania</dt><dd>{client.gdpr_purpose_financing ? 'Áno' : 'Nie'}</dd></div>
        </dl>
        {anonymized && <p className="mt-2 text-muted">Klient je anonymizovaný, údaje sa už nemenia.</p>}
      </section>

      {!anonymized && (isAdmin || client.owner_id === me.id) && (
        <section className="mb-6 rounded-2xl border border-subtle bg-white p-4 shadow-card" aria-labelledby="hotove-spravy">
          <h2 id="hotove-spravy" className="mb-2 text-xl font-semibold">Hotové správy</h2>
          <p className="mb-3 text-muted">Potvrdenie obhliadky, pripomienka alebo poďakovanie. Otvorí sa WhatsApp alebo SMS s vyplneným textom, odošlete ho sami.</p>
          <QuickMessage clientName={client.full_name} phone={client.phone} brokerName={me.fullName} address={mandateAddress} today={todayBratislava()} label="Pripraviť správu" />
          <p className="mt-3"><ButtonLink href={`/crm/kalendar/?obhliadka=1&klient=${client.id}`} variant="secondary">Naplánovať obhliadku</ButtonLink></p>
        </section>
      )}

      {isAdmin && !anonymized && (
        <section className="mb-6 rounded-2xl border border-subtle bg-white p-4 shadow-card" aria-labelledby="pridelenie">
          <h2 id="pridelenie" className="mb-2 text-xl font-semibold">Pridelenie makléra</h2>
          <form action={assignClient} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="id" value={client.id} />
            <label htmlFor="owner" className="block">
              <span className="mb-1 block font-medium">Maklér klienta</span>
              <select id="owner" name="owner" defaultValue={client.owner_id ?? ''} className={inputStyles} required>
                <option value="" disabled>Vyberte makléra</option>
                {owners.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
              </select>
            </label>
            <Button type="submit">Prideliť</Button>
          </form>
          <p className="mt-2 text-muted">Zmení sa len majiteľ klienta a jeho pobočka. Nábory a ocenenia sa odovzdávajú samostatne.</p>
        </section>
      )}

      <section className="mb-6" aria-labelledby="nabory">
        <h2 id="nabory" className="mb-2 text-xl font-semibold">Nábory</h2>
        {mandates.length === 0 ? <p className="text-muted">Klient zatiaľ nemá nábor.</p> : (
          <ul className="space-y-2">
            {mandates.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-subtle bg-white p-3 shadow-card">
                <Link href={`/crm/nabory/${m.id}/`} className="font-semibold underline-offset-4 hover:underline">{m.title}</Link>
                <span className="text-muted">{STATUS[m.status] ?? m.status} · {m.transaction === 'prenajom' ? 'prenájom' : 'predaj'} · {dateTime(m.created_at)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {inquiries.length > 0 && (
        <section className="mb-6" aria-labelledby="dopyty-kupujucich">
          <h2 id="dopyty-kupujucich" className="mb-2 text-xl font-semibold">Dopyty kupujúceho</h2>
          <ul className="space-y-2">
            {inquiries.map((q) => (
              <li key={q.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-subtle bg-white p-3 shadow-card">
                <span className="font-semibold">{q.categories.length > 0 ? q.categories.map((k) => CATEGORY[k] ?? k).join(', ') : 'Bez určenej kategórie'}</span>
                <span className="text-muted">{q.state_label ?? q.status}{q.broker_id ? ' · ' + (names.get(q.broker_id) ?? 'Maklér') : ''} · {dateTime(q.created_at)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mb-6" aria-labelledby="hlada">
        <h2 id="hlada" className="mb-2 text-xl font-semibold">Čo hľadá</h2>
        {wishes.length === 0 ? <p className="mb-3 text-muted">Zatiaľ bez kritérií. Zapíšte, čo klient hľadá, a Rozia nájde zodpovedajúce aktívne inzeráty.</p> : (
          <ul className="mb-3 space-y-2">
            {wishes.map((w) => (
              <li key={w.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-subtle bg-white p-3 shadow-card">
                <span className="font-medium">{describeWish(w)}</span>
                {canNote && (
                  <form action={deleteClientWish}>
                    <input type="hidden" name="id" value={client.id} /><input type="hidden" name="wish" value={w.id} />
                    <Button type="submit" variant="quiet" size="sm">Zmazať</Button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
        {canNote && wishes.length < 5 && (
          <form action={saveClientWish} className="grid grid-cols-2 gap-3 rounded-2xl border border-subtle bg-white p-4 shadow-card md:grid-cols-4">
            <input type="hidden" name="id" value={client.id} />
            <label className="block"><span className="mb-1 block text-base font-medium">Transakcia</span>
              <select name="transaction" defaultValue="predaj" className={inputStyles}><option value="predaj">Kúpa</option><option value="prenajom">Prenájom</option></select></label>
            <label className="block"><span className="mb-1 block text-base font-medium">Typ</span>
              <select name="type" defaultValue="" className={inputStyles}><option value="">Akýkoľvek</option>{PROPERTY_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select></label>
            <label className="col-span-2 block"><span className="mb-1 block text-base font-medium">Obce <span className="font-normal text-muted">(oddeľte čiarkou, najviac 5)</span></span>
              <input name="localities" maxLength={400} className={inputStyles} /></label>
            <label className="block"><span className="mb-1 block text-base font-medium">Cena od (€)</span><input name="price_min" inputMode="decimal" className={inputStyles} /></label>
            <label className="block"><span className="mb-1 block text-base font-medium">Cena do (€)</span><input name="price_max" inputMode="decimal" className={inputStyles} /></label>
            <label className="block"><span className="mb-1 block text-base font-medium">Plocha od (m²)</span><input name="area_min" inputMode="decimal" className={inputStyles} /></label>
            <label className="block"><span className="mb-1 block text-base font-medium">Izby od</span><input name="rooms_min" inputMode="decimal" className={inputStyles} /></label>
            <div className="col-span-full"><Button type="submit">Pridať kritérium</Button></div>
          </form>
        )}
        {wishes.length > 0 && (
          <div className="mt-4">
            <h3 className="mb-2 font-semibold">Zodpovedajúce ponuky ({offers.length})</h3>
            {offers.length === 0 ? <p className="text-muted">Teraz žiadny aktívny inzerát nezodpovedá. Zodpovedajúce ponuky sa ukážu tu, keď pribudnú.</p> : (
              <form action={sendOfferSelection}>
                <input type="hidden" name="id" value={client.id} />
                <ul className="space-y-2">
                  {offers.map((o) => {
                    const sent = sentAt.get(o.id);
                    return (
                      <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-subtle bg-white p-3 shadow-card">
                        <span className="flex items-center gap-3">
                          {canNote && !sent && <input type="checkbox" name="listing" value={o.id} defaultChecked aria-label={`Poslať: ${o.title}`} className="h-5 w-5" />}
                          <Link href={`/crm/inzeraty/${o.id}/`} className="font-semibold underline-offset-4 hover:underline">{o.title}</Link>
                          {sent && <span className="rounded-full bg-green-50 px-2 py-0.5 text-base text-green-700">Odoslané {dateTime(sent)}</span>}
                        </span>
                        <span className="tabular text-muted">{[o.locality, o.area_m2 ? `${o.area_m2} m²` : null, o.rooms ? `${o.rooms} izby` : null].filter(Boolean).join(' · ')}{' · '}{o.price_on_request ? 'cena dohodou' : eur(o.price)}</span>
                      </li>
                    );
                  })}
                </ul>
                {canNote && hasNew && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {client.email && <Button type="submit" name="channel" value="email">Poslať výber klientovi e-mailom</Button>}
                    <Button type="submit" name="channel" value="rucne" variant="quiet">Označiť ako odoslané (poslal som inak)</Button>
                  </div>
                )}
                {canNote && hasNew && !client.email && <p className="mt-2 text-muted">Klient nemá e-mail, výber môžete poslať inak a označiť ho.</p>}
              </form>
            )}
          </div>
        )}
      </section>

      {canNote && <CallNote clientId={client.id} today={todayBratislava()} />}

      <section aria-labelledby="poznamky">
        <h2 id="poznamky" className="mb-2 text-xl font-semibold">Poznámky</h2>
        {canNote && (
          <form action={addClientNote} className="mb-4 flex flex-col gap-2">
            <input type="hidden" name="id" value={client.id} />
            <label htmlFor="body" className="block">
              <span className="mb-1 block font-medium">Nová poznámka <span className="font-normal text-muted">(nepíšte rodné čísla ani čísla dokladov)</span></span>
              <textarea id="body" name="body" required maxLength={1000} rows={3} className={inputStyles} />
            </label>
            <div><Button type="submit">Pridať poznámku</Button></div>
          </form>
        )}
        {notes.length === 0 ? <p className="text-muted">Zatiaľ bez poznámok.</p> : (
          <ul className="space-y-2">
            {notes.map((n) => (
              <li key={n.id} className="rounded-2xl border border-subtle bg-white p-3 shadow-card">
                <p className="whitespace-pre-wrap">{n.body}</p>
                <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-muted">{n.author_id ? names.get(n.author_id) ?? 'Zamestnanec' : 'Zamestnanec'} · {dateTime(n.created_at)}</span>
                  {(isAdmin || n.author_id === me.id) && (
                    <form action={deleteClientNote}>
                      <input type="hidden" name="id" value={client.id} /><input type="hidden" name="note" value={n.id} />
                      <Button type="submit" variant="quiet" size="sm">Zmazať</Button>
                    </form>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
