import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireStaff } from '@/lib/crm/session';
import { Flash, PageTitle, dateTime } from '@/components/crm-ui';
import { Button } from '@/components/ui/button';
import { inputStyles } from '@/components/ui/field';
import { DOC_STATUS_LABEL, docLabel, summarize, type DocState } from '@/lib/crm/documents';
import { checkMandateDocument, setMandateDocument } from '@/app/crm/actions';

export const metadata: Metadata = { title: 'Doklady náboru' };
export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BADGE: Record<string, string> = {
  chyba: 'bg-warning-bg text-warning ring-warning/30',
  prijaty: 'bg-info-bg text-info ring-info/30',
  skontrolovany: 'bg-green-50 text-success ring-success/30',
  nepotrebny: 'bg-surface text-muted ring-subtle',
};

export default async function MandateDocuments({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; chyba?: string }> }) {
  const { id } = await params;
  const { ok, chyba } = await searchParams;
  if (!UUID.test(id)) notFound();
  const { supa, me } = await requireStaff('broker', 'admin');
  const isAdmin = me.role === 'admin';
  const [{ data: m }, { data, error }] = await Promise.all([
    supa.from('mandates').select('id, title, status, anonymized_at').eq('id', id).maybeSingle(),
    supa.rpc('mandate_documents_state', { p_mandate: id }),
  ]);
  if (!m) notFound();
  const states = (data ?? []) as DocState[];
  const sum = summarize(states);
  const mandate = m as { id: string; title: string; status: string; anonymized_at: string | null };
  const canEdit = !mandate.anonymized_at && (mandate.status === 'aktivny' || (isAdmin && mandate.status === 'predany'));

  return (
    <>
      <p className="mb-2"><Link href="/crm/doklady/" className="text-green-700 underline">← Kontrola dokladov</Link></p>
      <PageTitle lead={`Povinné doklady: ${sum.done} z ${sum.required}${sum.checked ? `, skontrolovaných ${sum.checked}` : ''}. Doklad označte ako prijatý, keď máte podpísaný originál alebo sken.`}>
        {mandate.title}
      </PageTitle>
      <p className="mb-4"><Link href={`/crm/nabory/${mandate.id}/`} className="font-semibold text-green-700 underline-offset-4 hover:underline">Otvoriť detail náboru →</Link></p>
      <Flash ok={ok} error={chyba ?? (error ? 'Doklady sa nepodarilo načítať.' : undefined)} />
      <p className="mb-4 rounded-xl border border-subtle bg-white px-4 py-3">
        Do poznámky nepíšte rodné čísla ani čísla dokladov, CRM eviduje len to, či doklad máte.
      </p>

      {states.length === 0 && !error ? (
        <p className="rounded-xl border border-dashed border-control bg-white px-4 py-8 text-center text-muted">Pre tento nábor nie sú nastavené žiadne pravidlá dokladov. Admin ich upraví v Nastaveniach.</p>
      ) : (
        <ul className="space-y-3">
          {states.map((d) => {
            const key = d.status ?? 'chyba';
            return (
              <li key={d.template_code} id={`d-${d.template_code}`} className="rounded-2xl border border-subtle bg-white p-4 shadow-card">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="text-lg font-semibold">{docLabel(d.template_code, d.title)}</h2>
                    <span className="text-muted">{d.requirement === 'povinna' ? 'Povinný' : 'Odporúčaný'}</span>
                  </div>
                  <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 font-semibold ring-1 ring-inset ${BADGE[key]}`}>{DOC_STATUS_LABEL[key]}</span>
                </div>
                {d.note && <p className="mt-2 text-muted">Poznámka: {d.note}</p>}
                {d.set_at && <p className="mt-1 text-muted">Zapísané {dateTime(d.set_at)}{d.checked_at ? `, skontrolované ${dateTime(d.checked_at)}` : ''}</p>}

                {canEdit && (
                  <div className="mt-3 flex flex-wrap items-end gap-3">
                    <form action={setMandateDocument} className="flex flex-wrap items-end gap-2">
                      <input type="hidden" name="id" value={mandate.id} />
                      <input type="hidden" name="code" value={d.template_code} />
                      <label htmlFor={`n-${d.template_code}`} className="block">
                        <span className="mb-1 block font-medium">Poznámka <span className="font-normal text-muted">(pri „Nepotrebný“ povinná)</span></span>
                        <input id={`n-${d.template_code}`} name="note" maxLength={300} defaultValue={d.note ?? ''} className={inputStyles} />
                      </label>
                      {key !== 'prijaty' && key !== 'skontrolovany' && <Button type="submit" name="status" value="prijaty">Prijatý</Button>}
                      {key !== 'nepotrebny' && key !== 'skontrolovany' && <Button type="submit" name="status" value="nepotrebny" variant="secondary">Nepotrebný</Button>}
                      {key !== 'chyba' && (key !== 'skontrolovany' || isAdmin) && <Button type="submit" name="status" value="chyba" variant="quiet">Vrátiť na „Chýba“</Button>}
                    </form>
                    {isAdmin && (key === 'prijaty' || key === 'skontrolovany') && (
                      <form action={checkMandateDocument}>
                        <input type="hidden" name="id" value={mandate.id} />
                        <input type="hidden" name="code" value={d.template_code} />
                        <input type="hidden" name="ok" value={key === 'skontrolovany' ? '0' : '1'} />
                        <Button type="submit" variant={key === 'skontrolovany' ? 'quiet' : 'brand'}>{key === 'skontrolovany' ? 'Zrušiť kontrolu' : 'Skontrolovať'}</Button>
                      </form>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
