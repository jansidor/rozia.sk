import type { Metadata } from 'next';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { requireStaff } from '@/lib/crm/session';
import { reviewBrokerInvoice } from '@/app/crm/actions';
import { Empty, Flash, PageTitle, one } from '@/components/crm-ui';
import { inputStyles } from '@/components/ui/field';
import { Button } from '@/components/ui/button';
import { BROKER_INVOICE_STATUS_LABEL, MAX_PDF_BYTES, type BrokerInvoiceRow } from '@/lib/crm/broker-invoice';
import { dateLabel, money } from '@/lib/crm/invoice';

export const metadata: Metadata = { title: 'Faktúry makléra' };
export const dynamic = 'force-dynamic';

interface Mandate { title: string; address: string | null }
interface Commission { mandate_id: string; broker_id: string; broker_amount: number; status: 'schvalena' | 'vyplatena'; mandate: Mandate | Mandate[] | null }

const BADGE = {
  nahrata: 'bg-warning-bg text-warning ring-warning/30',
  prijata: 'bg-green-50 text-success ring-success/30',
  vratena: 'bg-surface text-muted ring-subtle',
} as const;
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bratislava' }).format(new Date());
const download = (id: string) => `/crm/faktury/makleri/${id}/`;

function Badge({ s }: { s: BrokerInvoiceRow['status'] }) {
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 font-semibold ring-1 ring-inset ${BADGE[s]}`}>{BROKER_INVOICE_STATUS_LABEL[s]}</span>;
}

function UploadForm({ mandateId, amount }: { mandateId: string; amount: number }) {
  const p = `u-${mandateId}`;
  return (
    <form action="/crm/faktury/makleri/nahrat/" method="post" encType="multipart/form-data" className="mt-3 grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="mandate" value={mandateId} />
      <label htmlFor={`${p}-n`} className="block"><span className="mb-1 block font-medium">Číslo vašej faktúry</span><input id={`${p}-n`} name="number" required maxLength={40} className={inputStyles} /></label>
      <label htmlFor={`${p}-d`} className="block"><span className="mb-1 block font-medium">Dátum vystavenia</span><input id={`${p}-d`} name="issue_date" type="date" required max={today()} defaultValue={today()} className={inputStyles} /></label>
      <label htmlFor={`${p}-a`} className="block"><span className="mb-1 block font-medium">Suma na faktúre (€)</span><input id={`${p}-a`} name="amount" inputMode="decimal" required defaultValue={String(amount).replace('.', ',')} className={inputStyles} /></label>
      <label htmlFor={`${p}-f`} className="block"><span className="mb-1 block font-medium">PDF faktúry <span className="font-normal text-muted">(najviac {MAX_PDF_BYTES / 1024 / 1024} MB)</span></span><input id={`${p}-f`} name="file" type="file" accept="application/pdf,.pdf" required className={inputStyles} /></label>
      <label htmlFor={`${p}-p`} className="block sm:col-span-2"><span className="mb-1 block font-medium">Poznámka <span className="font-normal text-muted">(nepovinné)</span></span><input id={`${p}-p`} name="note" maxLength={500} className={inputStyles} /></label>
      <div className="sm:col-span-2"><Button type="submit">Nahrať faktúru</Button></div>
    </form>
  );
}

export default async function BrokerInvoices({ searchParams }: { searchParams: Promise<{ ok?: string; chyba?: string }> }) {
  const sp = await searchParams;
  const { supa, me } = await requireStaff('broker', 'admin', 'finance');
  const isBroker = me.role === 'broker';
  const isAdmin = me.role === 'admin';

  const [inv, com, staff] = await Promise.all([
    supa.from('broker_invoices').select('id, mandate_id, broker_id, number, issue_date, amount, original_name, status, note, reviewed_at, created_at').order('created_at', { ascending: false }).limit(1000),
    isBroker
      ? supa.from('deal_commissions').select('mandate_id, broker_id, broker_amount, status, mandate:mandates(title, address)').order('closed_at', { ascending: false }).limit(500)
      : Promise.resolve({ data: null, error: null }),
    isBroker ? Promise.resolve({ data: null }) : supa.from('staff').select('id, full_name').limit(500),
  ]);
  const invoices = (inv.data ?? []) as unknown as BrokerInvoiceRow[];
  const commissions = (com.data ?? []) as unknown as Commission[];
  const names = new Map(((staff.data ?? []) as { id: string; full_name: string }[]).map((s) => [s.id, s.full_name]));
  const byMandate = new Map<string, BrokerInvoiceRow[]>();
  for (const i of invoices) byMandate.set(i.mandate_id, [...(byMandate.get(i.mandate_id) ?? []), i]);

  return (
    <>
      <div className="no-print">
        <Link href="/crm/faktury/" className="mb-3 inline-flex min-h-11 items-center gap-1 font-semibold text-green-700 underline-offset-4 hover:underline">
          <ChevronLeft aria-hidden className="size-4" /> Faktúry
        </Link>
      </div>
      <PageTitle lead={isBroker ? 'Nahrajte svoju faktúru za výplatu provízie. Po kontrole ju admin prijme alebo vráti s dôvodom.' : 'Faktúry, ktoré makléri nahrali za výplatu provízií.'}>Faktúry makléra</PageTitle>
      <Flash ok={sp.ok} error={sp.chyba ?? (inv.error ? 'Faktúry sa nepodarilo načítať.' : undefined)} />

      {isBroker ? (
        commissions.length === 0 ? (
          <Empty>Faktúru môžete nahrať k obchodu, ktorému admin zaúčtoval províziu.</Empty>
        ) : (
          <ul className="space-y-3">
            {commissions.map((c) => {
              const m = one(c.mandate);
              const list = byMandate.get(c.mandate_id) ?? [];
              const active = list.find((i) => i.status !== 'vratena');
              const returned = list.find((i) => i.status === 'vratena');
              return (
                <li key={c.mandate_id} className="rounded-2xl border border-subtle bg-white p-4 shadow-card">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link href={`/crm/nabory/${c.mandate_id}/`} className="text-lg font-semibold underline-offset-4 hover:underline">{m?.title ?? 'Nábor'}</Link>
                      <span className="tabular block text-muted">{m?.address ? `${m.address} · ` : ''}výplata {money(c.broker_amount)}</span>
                    </div>
                    {active && <Badge s={active.status} />}
                  </div>
                  {active ? (
                    <p className="tabular mt-2">
                      Faktúra {active.number} z {dateLabel(active.issue_date)}, {money(active.amount)}.{' '}
                      <a href={download(active.id)} className="font-semibold text-green-700 underline-offset-4 hover:underline">Stiahnuť PDF</a>
                      {Math.abs(Number(active.amount) - Number(c.broker_amount)) > 0.005 && <span className="block text-muted">Suma sa líši od výplaty {money(c.broker_amount)}.</span>}
                    </p>
                  ) : (
                    <>
                      {returned && <p role="status" className="mt-2 rounded-xl border border-warning bg-warning-bg px-3 py-2 font-medium text-warning">Faktúra {returned.number} bola vrátená: {returned.note ?? 'bez dôvodu'}. Nahrajte opravenú.</p>}
                      <UploadForm mandateId={c.mandate_id} amount={Number(c.broker_amount)} />
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )
      ) : invoices.length === 0 ? (
        <Empty>Zatiaľ žiadna nahratá faktúra makléra.</Empty>
      ) : (
        <ul className="space-y-3">
          {invoices.map((i) => (
            <li key={i.id} className="rounded-2xl border border-subtle bg-white p-4 shadow-card">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-lg font-semibold">Faktúra {i.number} <span className="font-normal text-muted">· {names.get(i.broker_id) ?? 'Maklér'}</span></p>
                  <p className="tabular text-muted">{dateLabel(i.issue_date)} · {money(i.amount)} · nahratá {dateLabel(i.created_at)}</p>
                </div>
                <Badge s={i.status} />
              </div>
              <p className="mt-2">
                <a href={download(i.id)} className="font-semibold text-green-700 underline-offset-4 hover:underline">Stiahnuť PDF</a>
                {' · '}<Link href={`/crm/nabory/${i.mandate_id}/`} className="font-semibold text-green-700 underline-offset-4 hover:underline">Nábor</Link>
              </p>
              {i.note && <p className="mt-1 text-muted">Poznámka: {i.note}</p>}
              {isAdmin && i.status === 'nahrata' && (
                <form action={reviewBrokerInvoice} className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end">
                  <input type="hidden" name="id" value={i.id} />
                  <label htmlFor={`r-${i.id}`} className="block"><span className="mb-1 block font-medium">Dôvod vrátenia <span className="font-normal text-muted">(pri prijatí netreba)</span></span><input id={`r-${i.id}`} name="note" maxLength={500} className={inputStyles} /></label>
                  <Button type="submit" name="accept" value="1">Prijať</Button>
                  <Button type="submit" name="accept" value="0" variant="quiet">Vrátiť</Button>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
