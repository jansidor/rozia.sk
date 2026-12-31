import type { Metadata } from 'next';
import { fetchAll } from '@/lib/crm/fetch-all';
import Link from '@/components/crm-link';
import { requireStaff } from '@/lib/crm/session';
import { recordCommission, setCommissionPaid } from '@/app/crm/actions';
import { Empty, Flash, PageTitle, eur, one } from '@/components/crm-ui';
import { inputStyles } from '@/components/ui/field';
import { Button } from '@/components/ui/button';
import {
  COMMISSION_STATUS_LABEL, brokerSummary, levelShareInfo, paidInYear, pctLabel, suggestGross, type CommissionRow,
} from '@/lib/crm/commission';
import type { CareerStatus } from '@/lib/crm/career';
import { zonedYmd } from '@/lib/crm/zone';
import { TONE } from '@/lib/crm/tone';

export const metadata: Metadata = { title: 'Provízie' };
export const dynamic = 'force-dynamic';

interface MandateRef { id: string; title: string; address: string | null; broker_id: string; closed_at: string | null; asking_price: number | null; commission_pct: number | null }
type Row = CommissionRow & { mandate: MandateRef | MandateRef[] | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const day = (iso: string | null | undefined) =>
  iso ? new Intl.DateTimeFormat('sk-SK', { dateStyle: 'medium', timeZone: 'Europe/Bratislava' }).format(new Date(iso)) : '–';
const eur2 = (n: number | null | undefined) =>
  n == null ? '–' : new Intl.NumberFormat('sk-SK', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n));
const amountValue = (n: number | null | undefined) => (n == null ? '' : String(Number(n)).replace('.', ','));

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-2xl border border-subtle bg-white p-4 shadow-card">
      <dt className="text-muted">{label}</dt>
      <dd className="tabular mt-1 text-2xl font-semibold">{value}</dd>
      {hint && <dd className="mt-1 text-muted">{hint}</dd>}
    </div>
  );
}

function CommissionForm({ m, current }: { m: MandateRef; current?: CommissionRow | undefined }) {
  const p = `f-${m.id}`;
  const gross = current?.gross ?? suggestGross(m.asking_price, m.commission_pct);
  return (
    <form action={recordCommission} className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_2fr_auto] sm:items-end">
      <input type="hidden" name="id" value={m.id} />
      <label htmlFor={`${p}-price`} className="block">
        <span className="mb-1 block font-medium">Predajná cena (€)</span>
        <input id={`${p}-price`} name="sale_price" inputMode="decimal" defaultValue={amountValue(current?.sale_price ?? m.asking_price)} className={inputStyles} />
      </label>
      <label htmlFor={`${p}-gross`} className="block">
        <span className="mb-1 block font-medium">Provízia bez DPH (€)</span>
        <input id={`${p}-gross`} name="gross" inputMode="decimal" required defaultValue={amountValue(gross)} className={inputStyles} />
      </label>
      <label htmlFor={`${p}-note`} className="block">
        <span className="mb-1 block font-medium">Poznámka <span className="font-normal text-muted">(nepovinné)</span></span>
        <input id={`${p}-note`} name="note" maxLength={500} defaultValue={current?.note ?? ''} className={inputStyles} />
      </label>
      <Button type="submit">{current ? 'Uložiť opravu' : 'Zaúčtovať'}</Button>
    </form>
  );
}

export default async function Commissions({ searchParams }: { searchParams: Promise<{ ok?: string; chyba?: string; upravit?: string }> }) {
  const sp = await searchParams;
  const { supa, me } = await requireStaff('broker', 'admin');
  const isAdmin = me.role === 'admin';
  const editId = sp.upravit && UUID.test(sp.upravit) ? sp.upravit : null;

  const [{ data: cData, error: cErr }, { data: mData, error: mErr }, { data: staffData }, { data: profData }] = await Promise.all([
    fetchAll(() => supa
      .from('deal_commissions')
      .select('mandate_id, broker_id, closed_at, sale_price, gross, gci_12m, share, broker_amount, company_amount, status, paid_at, note, mandate:mandates(id, title, address, broker_id, closed_at, asking_price, commission_pct)')
      .order('closed_at', { ascending: false })
      .order('mandate_id')),
    fetchAll(() => supa
      .from('mandates')
      .select('id, title, address, broker_id, closed_at, asking_price, commission_pct')
      .eq('status', 'predany')
      .order('closed_at', { ascending: false })
      .order('id')),
    isAdmin ? supa.from('staff').select('id, full_name').limit(500) : Promise.resolve({ data: null }),
    supa.from('staff_profiles').select('staff_id, commission_pct').not('commission_pct', 'is', null),
  ]);
  const manualPct = new Map(((profData ?? []) as { staff_id: string; commission_pct: number }[]).map((p) => [p.staff_id, Number(p.commission_pct)]));
  const rows = (cData ?? []) as unknown as Row[];
  const booked = new Set(rows.map((r) => r.mandate_id));
  const pending = ((mData ?? []) as MandateRef[]).filter((m) => !booked.has(m.id));
  const names = new Map(((staffData ?? []) as { id: string; full_name: string }[]).map((s) => [s.id, s.full_name]));
  const now = new Date();

  // Podiel podľa kariérnej úrovne (career_status): maklér svoju, admin každého makléra z tabuľky.
  const careerOf = async (id: string) => (((await supa.rpc('career_status', { p_staff: id })).data ?? [])[0] as CareerStatus | undefined) ?? null;
  const brokerIds = isAdmin ? [...new Set(rows.map((r) => r.broker_id))] : [me.id];
  const careers = new Map(await Promise.all(brokerIds.map(async (id) => [id, await careerOf(id)] as const)));
  const shareFor = (id: string, fallback: number) => levelShareInfo(careers.get(id) ?? null, manualPct.get(id) ?? null, fallback);

  const mine = isAdmin ? [] : rows;
  const summary = brokerSummary(mine, now, manualPct.get(me.id) ?? null);
  const mineShare = shareFor(me.id, summary.shareNow);
  const unpaidAll = rows.filter((r) => r.status === 'schvalena').reduce((s, r) => s + Number(r.broker_amount), 0);
  const year = zonedYmd(now).y;
  const paidYear = paidInYear(rows, now);
  const yearAgo = new Date(now.getTime() - 365 * 86_400_000).getTime();
  const company12m = rows.filter((r) => Date.parse(r.closed_at) >= yearAgo).reduce((s, r) => s + Number(r.company_amount), 0);

  const byBroker = isAdmin
    ? brokerIds
        .map((id) => {
          const own = rows.filter((r) => r.broker_id === id);
          const base = brokerSummary(own, now, manualPct.get(id) ?? null);
          const info = shareFor(id, base.shareNow);
          return { id, name: names.get(id) ?? 'Maklér', ...base, shareNow: info.share, hint: info.hint };
        })
        .sort((a, b) => b.gci12m - a.gci12m)
    : [];

  return (
    <>
      <PageTitle
        lead={isAdmin
          ? 'Provízie z uzavretých obchodov: zaúčtovanie, podiel makléra a výplaty.'
          : 'Vaše provízie z uzavretých obchodov a podiel podľa úrovne.'}
      >
        Provízie
      </PageTitle>
      <Flash ok={sp.ok} error={sp.chyba ?? (cErr || mErr ? 'Provízie sa nepodarilo načítať.' : undefined)} />

      <dl className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {isAdmin ? (
          <>
            <Stat label="Na zaúčtovanie" value={String(pending.length)} hint="uzavreté obchody bez provízie" />
            <Stat label="Na vyplatenie maklérom" value={eur(unpaidAll)} />
            <Stat label={`Vyplatené v roku ${year}`} value={eur(paidYear)} />
            <Stat label="Podiel Rozie za 12 mesiacov" value={eur(company12m)} />
          </>
        ) : (
          <>
            <Stat label="Hrubá provízia za 12 mesiacov" value={eur(summary.gci12m)} />
            <Stat
              label="Váš podiel pri ďalšom obchode"
              value={pctLabel(mineShare.share)}
              hint={mineShare.hint}
            />
            <Stat label="Na vyplatenie" value={eur(summary.unpaid)} />
            <Stat label={`Vyplatené v roku ${year}`} value={eur(summary.paidThisYear)} />
          </>
        )}
      </dl>

      {pending.length > 0 && (
        <section aria-labelledby="na-zauctovanie" className="mb-8">
          <h2 id="na-zauctovanie" className="mb-3 text-xl font-semibold">{isAdmin ? 'Na zaúčtovanie' : 'Čaká na zaúčtovanie'}</h2>
          {!isAdmin && <p className="mb-3 text-muted">Uzavreté obchody, ku ktorým admin ešte nezapísal skutočnú províziu.</p>}
          <ul className="space-y-3">
            {pending.map((m) => (
              <li key={m.id} id={`p-${m.id}`} className="rounded-2xl border border-subtle bg-white p-4 shadow-card">
                <Link href={`/crm/nabory/${m.id}/`} className="text-lg font-semibold underline-offset-4 hover:underline">{m.title}</Link>
                <span className="block text-muted">
                  {[isAdmin ? names.get(m.broker_id) : null, m.address, `uzavretý ${day(m.closed_at)}`].filter(Boolean).join(' · ')}
                </span>
                {isAdmin && (
                  <>
                    <span className="block text-muted">
                      Údaje náboru: cena {eur(m.asking_price)}, provízia {m.commission_pct != null ? `${String(m.commission_pct).replace('.', ',')} %` : '–'}. Zadajte skutočné sumy z faktúry.
                    </span>
                    <CommissionForm m={m} />
                  </>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {isAdmin && byBroker.length > 0 && (
        <section aria-labelledby="podla-maklerov" className="mb-8">
          <h2 id="podla-maklerov" className="mb-3 text-xl font-semibold">Podľa maklérov</h2>
          <div className="overflow-x-auto rounded-2xl border border-subtle bg-white shadow-card">
            <table className="tabular w-full min-w-[40rem] text-left">
              <thead className="text-muted">
                <tr>
                  <th scope="col" className="px-4 py-2 font-medium">Maklér</th>
                  <th scope="col" className="px-4 py-2 font-medium">Hrubá provízia 12 m.</th>
                  <th scope="col" className="px-4 py-2 font-medium">Podiel teraz</th>
                  <th scope="col" className="px-4 py-2 font-medium">Úroveň a postup</th>
                  <th scope="col" className="px-4 py-2 font-medium">Na vyplatenie</th>
                </tr>
              </thead>
              <tbody>
                {byBroker.map((b) => (
                  <tr key={b.id} className="border-t border-subtle">
                    <th scope="row" className="px-4 py-2 font-semibold">{b.name}</th>
                    <td className="px-4 py-2">{eur(b.gci12m)}</td>
                    <td className="px-4 py-2">{pctLabel(b.shareNow)}{b.manual ? ' (určené)' : ''}</td>
                    <td className="px-4 py-2">{b.hint}</td>
                    <td className="px-4 py-2">{eur(b.unpaid)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section aria-labelledby="zauctovane" className="mb-8">
        <h2 id="zauctovane" className="mb-3 text-xl font-semibold">Zaúčtované provízie</h2>
        {rows.length === 0 ? (
          <Empty>Zatiaľ žiadna zaúčtovaná provízia.</Empty>
        ) : (
          <ul className="space-y-3">
            {rows.map((r) => {
              const m = one(r.mandate);
              const paid = r.status === 'vyplatena';
              return (
                <li key={r.mandate_id} id={`p-${r.mandate_id}`} className="rounded-2xl border border-subtle bg-white p-4 shadow-card">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link href={`/crm/nabory/${r.mandate_id}/`} className="text-lg font-semibold underline-offset-4 hover:underline">{m?.title ?? 'Nábor'}</Link>
                      <span className="block text-muted">
                        {[isAdmin ? names.get(r.broker_id) : null, `uzavretý ${day(r.closed_at)}`].filter(Boolean).join(' · ')}
                      </span>
                    </div>
                    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 font-semibold ring-1 ring-inset ${paid ? TONE.emerald.badge : TONE.amber.badge}`}>
                      {COMMISSION_STATUS_LABEL[r.status]}{paid ? ` ${day(r.paid_at)}` : ''}
                    </span>
                  </div>
                  <dl className={`tabular mt-3 grid grid-cols-2 gap-x-4 gap-y-2 ${isAdmin ? "sm:grid-cols-5" : "sm:grid-cols-4"}`}>
                    <div><dt className="text-muted">Predajná cena</dt><dd>{eur(r.sale_price)}</dd></div>
                    <div><dt className="text-muted">Provízia bez DPH</dt><dd>{eur2(r.gross)}</dd></div>
                    <div><dt className="text-muted">Podiel makléra</dt><dd>{pctLabel(Number(r.share))} <span className="text-muted">(12 m.: {eur(r.gci_12m)})</span></dd></div>
                    <div><dt className="text-muted">Výplata makléra</dt><dd className="font-semibold">{eur2(r.broker_amount)}</dd></div>
                    {isAdmin && <div><dt className="text-muted">Podiel Rozie</dt><dd>{eur2(r.company_amount)}</dd></div>}
                  </dl>
                  {r.note && <p className="mt-2 text-muted">Poznámka: {r.note}</p>}
                  {isAdmin && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <form action={setCommissionPaid}>
                        <input type="hidden" name="id" value={r.mandate_id} />
                        <input type="hidden" name="paid" value={paid ? '0' : '1'} />
                        <Button type="submit" variant={paid ? 'quiet' : 'secondary'}>{paid ? 'Vrátiť medzi nevyplatené' : 'Označiť ako vyplatenú'}</Button>
                      </form>
                      {!paid && editId !== r.mandate_id && (
                        <Link href={`/crm/provizie/?upravit=${r.mandate_id}#p-${r.mandate_id}`} className="inline-flex min-h-11 items-center px-2 font-semibold text-green-700 underline-offset-4 hover:underline">
                          Opraviť sumy
                        </Link>
                      )}
                    </div>
                  )}
                  {isAdmin && !paid && editId === r.mandate_id && m && <CommissionForm m={m} current={r} />}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="pravidla" className="rounded-2xl border border-subtle bg-white p-4 shadow-card">
        <h2 id="pravidla" className="text-xl font-semibold">Ako sa počíta</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>Podiel makléra sa určí pri každom obchode podľa jeho kariérnej úrovne v čase uzavretia (percento úrovne je v Nastavenia → Kariérne úrovne). Počítajú sa predošlé uzavreté obchody a obchody z minulosti, predaj od 4 000 € hrubej odmeny za celý obchod, od 2 000 € za pol obchodu, menej sa nepočíta. Obchod, ktorým maklér dosiahne vyššiu úroveň, sa ešte počíta starým percentom. Admin môže určiť aj vlastné percento na karte používateľa. Viac ako 70 % nie je.</li>
          <li>Výplata makléra = provízia bez DPH × podiel, zvyšok je podiel Rozie. Poplatok za platformu sa tu neodpočítava.</li>
          <li>Províziu zapisuje admin podľa faktúry. Údaje náboru sa tým nemenia. Vyplatená provízia sa už nedá zmeniť.</li>
          <li>Keď sa dodatočne zaúčtuje starší obchod, nevyplatené novšie provízie toho makléra sa prepočítajú.</li>
        </ul>
      </section>
    </>
  );
}
