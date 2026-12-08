import type { Metadata } from 'next';
import Link from 'next/link';
import { requireStaff } from '@/lib/crm/session';
import { decideCredit } from '@/app/crm/actions';
import { Empty, Flash, PageTitle } from '@/components/crm-ui';
import { inputStyles } from '@/components/ui/field';
import { Button } from '@/components/ui/button';
import { dateLabel, money, type InvoiceRow } from '@/lib/crm/invoice';

export const metadata: Metadata = { title: 'Dobropisy' };
export const dynamic = 'force-dynamic';

interface Request {
  id: string; invoice_id: string; requested_by: string; reason: string; amount_net: number | null;
  status: 'caka' | 'schvalena' | 'zamietnuta'; decided_at: string | null; decision_note: string | null; credit_invoice_id: string | null; created_at: string;
}
type Inv = Pick<InvoiceRow, 'id' | 'kind' | 'number' | 'customer' | 'net' | 'gross' | 'broker_id' | 'issue_date' | 'credited_invoice_id'>;

const STATUS: Record<Request['status'], { label: string; cls: string }> = {
  caka: { label: 'Čaká na schválenie', cls: 'bg-warning-bg text-warning ring-warning/30' },
  schvalena: { label: 'Schválená', cls: 'bg-green-50 text-success ring-success/30' },
  zamietnuta: { label: 'Zamietnutá', cls: 'bg-surface text-muted ring-subtle' },
};

export default async function Credits({ searchParams }: { searchParams: Promise<{ ok?: string; chyba?: string }> }) {
  const sp = await searchParams;
  const { supa, me } = await requireStaff('broker', 'admin', 'finance');
  const isAdmin = me.role === 'admin';
  const [req, inv, staff] = await Promise.all([
    supa.from('credit_requests')
      .select('id, invoice_id, requested_by, reason, amount_net, status, decided_at, decision_note, credit_invoice_id, created_at')
      .order('created_at', { ascending: false }).limit(500),
    supa.from('invoices').select('id, kind, number, customer, net, gross, broker_id, issue_date, credited_invoice_id').order('issue_date', { ascending: false }).limit(1000),
    isAdmin ? supa.from('staff').select('id, full_name').limit(500) : Promise.resolve({ data: null }),
  ]);
  const requests = (req.data ?? []) as unknown as Request[];
  const invoices = new Map(((inv.data ?? []) as unknown as Inv[]).map((i) => [i.id, i]));
  const names = new Map(((staff.data ?? []) as { id: string; full_name: string }[]).map((s) => [s.id, s.full_name]));
  const credits = ((inv.data ?? []) as unknown as Inv[]).filter((i) => i.kind === 'dobropis');
  const waiting = requests.filter((r) => r.status === 'caka');

  return (
    <>
      <PageTitle lead={isAdmin ? 'Žiadosti maklérov o dobropis. Po schválení sa vystaví dobropis k pôvodnej faktúre.' : 'Žiadosti o dobropis k faktúram vašich obchodov. O žiadosť požiadate na detaile faktúry.'}>Dobropisy</PageTitle>
      <Flash ok={sp.ok} error={sp.chyba ?? (req.error ? 'Žiadosti sa nepodarilo načítať.' : undefined)} />

      <section aria-labelledby="ziadosti" className="mb-8">
        <h2 id="ziadosti" className="mb-3 text-xl font-semibold">Žiadosti {waiting.length > 0 && <span className="text-muted">({waiting.length} čaká)</span>}</h2>
        {requests.length === 0 ? (
          <Empty>Zatiaľ žiadna žiadosť o dobropis.</Empty>
        ) : (
          <ul className="space-y-3">
            {requests.map((r) => {
              const i = invoices.get(r.invoice_id);
              const st = STATUS[r.status];
              const credit = r.credit_invoice_id ? invoices.get(r.credit_invoice_id) : null;
              return (
                <li key={r.id} className="rounded-2xl border border-subtle bg-white p-4 shadow-card">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link href={`/crm/faktury/${r.invoice_id}/`} className="text-lg font-semibold underline-offset-4 hover:underline">Faktúra {i?.number ?? ''}</Link>
                      <span className="block text-muted">
                        {[i?.customer?.name, isAdmin ? names.get(r.requested_by) : null, `požiadané ${dateLabel(r.created_at)}`].filter(Boolean).join(' · ')}
                      </span>
                    </div>
                    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 font-semibold ring-1 ring-inset ${st.cls}`}>{st.label}</span>
                  </div>
                  <p className="mt-2">{r.reason}</p>
                  <p className="tabular mt-1 text-muted">Suma bez DPH: {r.amount_net == null ? 'celý zostatok faktúry' : money(r.amount_net)}</p>
                  {r.decision_note && <p className="mt-1 text-muted">Poznámka admina: {r.decision_note}</p>}
                  {credit && <p className="mt-1"><Link href={`/crm/faktury/${credit.id}/`} className="font-semibold text-green-700 underline-offset-4 hover:underline">Dobropis {credit.number}</Link></p>}
                  {isAdmin && r.status === 'caka' && (
                    <form action={decideCredit} className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end">
                      <input type="hidden" name="id" value={r.id} />
                      <label htmlFor={`n-${r.id}`} className="block">
                        <span className="mb-1 block font-medium">Poznámka <span className="font-normal text-muted">(nepovinné)</span></span>
                        <input id={`n-${r.id}`} name="note" maxLength={500} className={inputStyles} />
                      </label>
                      <Button type="submit" name="approve" value="1">Schváliť a vystaviť</Button>
                      <Button type="submit" name="approve" value="0" variant="quiet">Zamietnuť</Button>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="vystavene" className="mb-8">
        <h2 id="vystavene" className="mb-3 text-xl font-semibold">Vystavené dobropisy</h2>
        {credits.length === 0 ? (
          <Empty>Zatiaľ žiadny dobropis.</Empty>
        ) : (
          <ul className="space-y-2">
            {credits.map((c) => (
              <li key={c.id} className="tabular flex flex-wrap items-baseline justify-between gap-2 rounded-xl border border-subtle bg-white px-4 py-3">
                <Link href={`/crm/faktury/${c.id}/`} className="font-semibold underline-offset-4 hover:underline">{c.number}</Link>
                <span className="text-muted">k {c.credited_invoice_id ? invoices.get(c.credited_invoice_id)?.number : '–'} · {dateLabel(c.issue_date)} · {c.customer?.name}</span>
                <span>−{money(c.gross)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
