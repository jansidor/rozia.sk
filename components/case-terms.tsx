import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { inputStyles } from '@/components/ui/field';
import { eur } from '@/components/crm-ui';
import { recordCommission, saveCaseTerms, saveDeadline } from '@/app/crm/actions';
import { setListingPortal } from '@/app/crm/listing-actions';
import { grossAfterRecalc } from '@/lib/crm/case';
import { pctLabel } from '@/lib/crm/commission';

const eur2 = (n: number | null) => (n == null ? '–' : new Intl.NumberFormat('sk-SK', { style: 'currency', currency: 'EUR' }).format(n));
const day = (iso: string | null) => (iso ? new Intl.DateTimeFormat('sk-SK', { dateStyle: 'medium', timeZone: 'Europe/Bratislava' }).format(new Date(iso)) : '–');

export interface CaseTermsData {
  mandateId: string; brokerName: string | null; branchName: string | null; share: number | null;
  cooperation: boolean; cooperationShare: number; tip: boolean; tipPct: number;
  tipperId: string | null; tippers: { id: string; label: string }[]; colleagues: { id: string; name: string }[];
  salePrice: number | null; gross: number | null; portalUrl: string | null; listingId: string | null;
  canEdit: boolean; canBook: boolean; commissionPaid: boolean; closed: boolean; canDates: boolean; canPortal: boolean; deadlineKinds: { rezervacia: string | null; sprostredkovanie: string | null };
}

const label = 'mb-1.5 block text-base font-medium';
const readonly = 'min-h-11 rounded-xl border border-subtle bg-surface px-3.5 py-2.5';
const num = (n: number) => String(n).replace('.', ',');

/** Karta „Obchodný prípad“ ako v pôvodnom CRM. Ceny, provízia a termíny sú len zobrazené z miesta, kde sa evidujú (Provízie, Termíny, Inzerát), aby nič nebolo dvakrát. */
export function CaseTerms({ d }: { d: CaseTermsData }) {
  const after = grossAfterRecalc(d.gross, d.cooperation, d.cooperationShare, d.tip, d.tipPct);
  const safeUrl = d.portalUrl && /^https:\/\//i.test(d.portalUrl) ? d.portalUrl : null;
  return (
    <section className="mb-6 rounded-2xl border border-subtle bg-white p-5 shadow-card" aria-labelledby="pripad-udaje">
      <h2 id="pripad-udaje" className="sr-only">Obchodný prípad</h2>
      <div className="grid gap-5 md:grid-cols-2">
        <div><span className={label}>Maklér</span><p className={readonly}>{d.brokerName ?? '–'}{d.branchName ? ` · ${d.branchName}` : ''}</p>{d.canEdit && <span className="mt-1 block text-base text-muted">Zmena makléra: Odovzdať kolegovi nižšie.</span>}</div>
        <div>
          <span className={label}>Pozícia a koeficient RM</span>
          <p className={readonly}>{d.share == null ? 'Podiel sa určí pri zaúčtovaní provízie' : `Podiel makléra pri ďalšom obchode ${pctLabel(d.share)}`}</p>
        </div>
      </div>

      <form action={saveCaseTerms} className="mt-5 space-y-5">
        <input type="hidden" name="id" value={d.mandateId} />
        <div className="grid gap-5 md:grid-cols-2">
          <div>
            <span className={label}>Spolupráca</span>
            <label className="inline-flex min-h-11 items-center gap-3"><input type="checkbox" name="cooperation" value="1" defaultChecked={d.cooperation} disabled={!d.canEdit} className="size-5" /> Áno (spolupracujeme s kolegom z inej realitky)</label>
          </div>
          <div>
            <label htmlFor="share" className={label}>Spolupráca podiel v %</label>
            <input id="share" name="share" inputMode="decimal" defaultValue={num(d.cooperationShare)} disabled={!d.canEdit} className={`${inputStyles} max-w-40`} />
            <span className="mt-1 block text-base text-muted">Náš podiel z provízie, zvyšok má kolega.</span>
          </div>
          <div>
            <span className={label}>Tipérstvo</span>
            <label className="inline-flex min-h-11 items-center gap-3"><input type="checkbox" name="tip" value="1" defaultChecked={d.tip} disabled={!d.canEdit} className="size-5" /> Áno (klienta nám odporučil tipér)</label>
          </div>
          <div>
            <label htmlFor="tip_pct" className={label}>Tipérstvo %</label>
            <input id="tip_pct" name="tip_pct" inputMode="decimal" defaultValue={num(d.tipPct)} disabled={!d.canEdit} className={`${inputStyles} max-w-40`} />
          </div>
          <div className="md:col-span-2">
            <label htmlFor="tipper" className={label}>Tipér</label>
            <select id="tipper" name="tipper" defaultValue={d.tipperId ?? ''} disabled={!d.canEdit} className={`${inputStyles} max-w-md`}>
              <option value="">Bez priradeného tipéra</option>
              {d.tippers.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
              {d.canEdit && <option value="new">+ Nový tipér…</option>}
            </select>
            <span className="mt-1 block text-base text-muted">Tipér sa uloží len pri zapnutom tipérstve. Percento vyššie je jeho podiel z provízie.</span>
            {d.canEdit && (
              <details className="mt-3 rounded-xl border border-subtle p-3">
                <summary className="cursor-pointer font-medium">Údaje nového tipéra (vyplňte, ak ste vybrali „Nový tipér“)</summary>
                <div className="mt-3 grid gap-4 md:grid-cols-2">
                  <div>
                    <label htmlFor="new_kind" className={label}>Druh</label>
                    <select id="new_kind" name="new_kind" defaultValue="externy" className={inputStyles}>
                      <option value="externy">Externý človek</option>
                      <option value="kolega">Kolega z Rozie</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="new_staff" className={label}>Kolega (pri druhu Kolega)</label>
                    <select id="new_staff" name="new_staff" defaultValue="" className={inputStyles}>
                      <option value="">–</option>
                      {d.colleagues.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="new_name" className={label}>Meno (pri externom)</label>
                    <input id="new_name" name="new_name" maxLength={120} className={inputStyles} />
                  </div>
                  <div>
                    <label htmlFor="new_contact" className={label}>Kontakt (nepovinné)</label>
                    <input id="new_contact" name="new_contact" maxLength={200} className={inputStyles} />
                  </div>
                </div>
              </details>
            )}
          </div>
        </div>
        {d.canEdit
          ? <div className="flex justify-end"><Button type="submit">Uložiť zmeny</Button></div>
          : <p className="text-base text-muted">Uzavretý obchod mení už len admin.</p>}
      </form>

      <div className="mt-5 border-t border-subtle pt-5">
        {d.canBook && d.closed && !d.commissionPaid ? (
          <form action={recordCommission} className="grid gap-5 md:grid-cols-3">
            <input type="hidden" name="id" value={d.mandateId} /><input type="hidden" name="from" value="nabor" />
            <div><label htmlFor="sale_price" className={label}>Predajná cena (€)</label><input id="sale_price" name="sale_price" inputMode="decimal" defaultValue={d.salePrice == null ? '' : num(d.salePrice)} className={inputStyles} /></div>
            <div><label htmlFor="gross" className={label}>Brutto odmena (€)</label><input id="gross" name="gross" inputMode="decimal" required defaultValue={d.gross == null ? '' : num(d.gross)} className={inputStyles} /></div>
            <div><span className={label}>Brutto odmena po prepočte</span><p className={readonly}>{eur2(after)}</p></div>
            <div className="md:col-span-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-base text-muted">Zaúčtuje províziu ako v Províziách (podiel makléra sa vypočíta sám).</span>
              <Button type="submit" variant="secondary">{d.gross == null ? 'Zaúčtovať províziu' : 'Uložiť sumy'}</Button>
            </div>
          </form>
        ) : (
          <>
            <div className="grid gap-5 md:grid-cols-3">
              <div><span className={label}>Predajná cena</span><p className={readonly}>{d.salePrice == null ? '–' : eur(d.salePrice)}</p></div>
              <div><span className={label}>Brutto odmena</span><p className={readonly}>{eur2(d.gross)}</p></div>
              <div><span className={label}>Brutto odmena po prepočte</span><p className={readonly}>{eur2(after)}</p></div>
            </div>
            <p className="mt-2 text-base text-muted">
              {d.commissionPaid
                ? 'Provízia je vyplatená, preto sa už nedá meniť. Opravu robí admin v Províziách po vrátení medzi nevyplatené.'
                : d.closed
                  ? <>Skutočné sumy zapisuje admin po uzavretí obchodu (tu alebo v <Link href={`/crm/provizie/#p-${d.mandateId}`} className="text-green-700 underline">Províziách</Link>).</>
                  : <>Brutto odmena sa zapíše po uzavretí obchodu. Cenu nehnuteľnosti a dohodnuté % provízie upravíte v <a href="#cena-udaje" className="text-green-700 underline">Údajoch nižšie</a>.</>}
              {' '}Prepočet = provízia × podiel spolupráce − tipérstvo.
            </p>
          </>
        )}
      </div>

      <div className="mt-5 border-t border-subtle pt-5">
        <div className="grid gap-5 md:grid-cols-2">
          {([['rezervacia', 'Dátum platnosti zmluvy o rezervácii (do kedy treba podpísať KZ)'], ['sprostredkovanie', 'Dátum platnosti zmluvy o sprostredkovaní']] as const).map(([kind, text]) => (
            <div key={kind}>
              {d.canDates ? (
                <form action={saveDeadline}>
                  <input type="hidden" name="id" value={d.mandateId} /><input type="hidden" name="kind" value={kind} />
                  <label htmlFor={`d-${kind}`} className={label}>{text}</label>
                  <div className="flex gap-2">
                    <input id={`d-${kind}`} name="date" type="date" defaultValue={d.deadlineKinds[kind] ?? ''} className={inputStyles} />
                    <Button type="submit" variant="secondary">Uložiť</Button>
                  </div>
                </form>
              ) : (<><span className={label}>{text}</span><p className={readonly}>{day(d.deadlineKinds[kind])}</p></>)}
            </div>
          ))}
        </div>
        <p className="mt-2 text-base text-muted">Dátumy sú aj v Termínoch a lehotách a v Kalendári, evidujú sa len raz. Prázdny dátum termín zruší.</p>
      </div>

      <div className="mt-5 border-t border-subtle pt-5">
        {d.canPortal && d.listingId ? (
          <form action={setListingPortal}>
            <input type="hidden" name="id" value={d.listingId} /><input type="hidden" name="mandate" value={d.mandateId} />
            <input type="hidden" name="portal" value="nehnutelnosti" /><input type="hidden" name="action" value="zapisat" />
            <label htmlFor="portal-url" className={label}>Nehnuteľnosti.sk URL</label>
            <div className="flex gap-2">
              <input id="portal-url" name="url" type="url" inputMode="url" defaultValue={safeUrl ?? ''} placeholder="https://www.nehnutelnosti.sk/…" className={inputStyles} />
              <Button type="submit" variant="secondary">Uložiť</Button>
            </div>
            <span className="mt-1 block text-base text-muted">Uloží sa k inzerátu tejto nehnuteľnosti a označí ho ako zverejnený na portáli.</span>
          </form>
        ) : (
          <>
            <span className={label}>Nehnuteľnosti.sk URL</span>
            <p className={readonly}>{safeUrl ? <a href={safeUrl} target="_blank" rel="noopener noreferrer" className="break-all text-green-700 underline">{safeUrl}</a> : d.listingId ? 'Zatiaľ nezverejnené' : 'Najprv vytvorte inzerát v Detaile nehnuteľnosti.'}</p>
          </>
        )}
      </div>
    </section>
  );
}
