import type { Metadata } from 'next';
import Link from '@/components/crm-link';
import { notFound } from 'next/navigation';
import { requireStaff } from '@/lib/crm/session';
import { Flash, PageTitle, dateTime } from '@/components/crm-ui';
import { Button } from '@/components/ui/button';
import { inputStyles } from '@/components/ui/field';
import {
  AML_METHOD_LABEL, AML_PARTY_LABEL, AML_REVIEW_LABEL, AML_RISK_LABEL, type AmlCheck, type AmlParty,
} from '@/lib/crm/aml';
import { deleteAmlCheck, reviewAmlCheck, saveAmlCheck } from '@/app/crm/actions';

export const metadata: Metadata = { title: 'AML / KYC náboru' };
export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BADGE = {
  caka: 'bg-info-bg text-info ring-info/30',
  schvaleny: 'bg-green-50 text-success ring-success/30',
  zamietnuty: 'bg-danger-bg text-danger ring-danger/30',
} as const;

function CheckForm({ mandateId, c, party }: { mandateId: string; c?: AmlCheck; party?: AmlParty }) {
  const k = c?.id ?? `new-${party}`;
  return (
    <form action={saveAmlCheck} className="mt-3 grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="id" value={mandateId} />
      <input type="hidden" name="aid" value={c?.id ?? ''} />
      <input type="hidden" name="party" value={c?.party ?? party} />
      <label htmlFor={`l-${k}`} className="block sm:col-span-2">
        <span className="mb-1 block font-medium">Označenie osoby <span className="font-normal text-muted">(napr. Predávajúci 1, nie rodné číslo)</span></span>
        <input id={`l-${k}`} name="label" required maxLength={60} defaultValue={c?.label ?? ''} className={inputStyles} />
      </label>
      <label className="flex items-center gap-2"><input type="checkbox" name="questionnaire" value="1" defaultChecked={c?.questionnaire_received ?? false} className="size-5" /> AML dotazník prijatý</label>
      <label className="flex items-center gap-2"><input type="checkbox" name="verified" value="1" defaultChecked={c?.identity_verified ?? false} className="size-5" /> Totožnosť overená</label>
      <label htmlFor={`m-${k}`} className="block">
        <span className="mb-1 block font-medium">Spôsob overenia</span>
        <select id={`m-${k}`} name="method" defaultValue={c?.method ?? ''} className={inputStyles}>
          <option value="">Neuvedené</option>
          {Object.entries(AML_METHOD_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </label>
      <label htmlFor={`r-${k}`} className="block">
        <span className="mb-1 block font-medium">Riziko</span>
        <select id={`r-${k}`} name="risk" defaultValue={c?.risk ?? 'nizky'} className={inputStyles}>
          {Object.entries(AML_RISK_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </label>
      <label htmlFor={`n-${k}`} className="block sm:col-span-2">
        <span className="mb-1 block font-medium">Poznámka <span className="font-normal text-muted">(nepíšte rodné čísla ani čísla dokladov)</span></span>
        <input id={`n-${k}`} name="note" maxLength={300} defaultValue={c?.note ?? ''} className={inputStyles} />
      </label>
      <div className="sm:col-span-2"><Button type="submit">{c ? 'Uložiť zmeny' : 'Pridať záznam'}</Button></div>
    </form>
  );
}

export default async function MandateAml({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; chyba?: string }> }) {
  const { id } = await params;
  const { ok, chyba } = await searchParams;
  if (!UUID.test(id)) notFound();
  const { supa, me } = await requireStaff('broker', 'admin');
  const isAdmin = me.role === 'admin';
  const [{ data: m }, { data, error }] = await Promise.all([
    supa.from('mandates').select('id, title, status, anonymized_at').eq('id', id).maybeSingle(),
    supa.from('aml_checks')
      .select('id, mandate_id, party, label, questionnaire_received, identity_verified, method, risk, note, review_status, updated_at, reviewed_at, review_note')
      .eq('mandate_id', id).order('created_at'),
  ]);
  if (!m) notFound();
  const mandate = m as { id: string; title: string; status: string; anonymized_at: string | null };
  const checks = (data ?? []) as AmlCheck[];
  const canEdit = !mandate.anonymized_at && (mandate.status === 'aktivny' || (isAdmin && mandate.status === 'predany'));

  return (
    <>
      <p className="mb-2"><Link href="/crm/aml/" className="text-green-700 underline">← AML / KYC</Link></p>
      <PageTitle lead="Za každú stranu obchodu zapíšte, či máte AML dotazník a či ste overili totožnosť. Admin záznam schváli.">{mandate.title}</PageTitle>
      <p className="mb-4"><Link href={`/crm/nabory/${mandate.id}/`} className="font-semibold text-green-700 underline-offset-4 hover:underline">Otvoriť detail náboru →</Link></p>
      <Flash ok={ok} error={chyba ?? (error ? 'Záznamy sa nepodarilo načítať.' : undefined)} />
      <p className="mb-4 rounded-xl border border-subtle bg-white px-4 py-3">CRM eviduje len to, či je dotazník a overenie hotové. Rodné čísla, čísla dokladov ani kópie dokladov sem nezadávajte.</p>

      {(['predavajuci', 'kupujuci'] as AmlParty[]).map((party) => {
        const list = checks.filter((c) => c.party === party);
        return (
          <section key={party} className="mb-8" aria-labelledby={`h-${party}`}>
            <h2 id={`h-${party}`} className="mb-3 text-xl font-semibold">{AML_PARTY_LABEL[party]}</h2>
            {list.length === 0 && <p className="mb-3 text-muted">Zatiaľ bez záznamu.</p>}
            <ul className="space-y-3">
              {list.map((c) => {
                const locked = c.review_status === 'schvaleny' && !isAdmin;
                return (
                  <li key={c.id} className="rounded-2xl border border-subtle bg-white p-4 shadow-card">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <h3 className="text-lg font-semibold">{c.label}</h3>
                      <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 font-semibold ring-1 ring-inset ${BADGE[c.review_status]}`}>{AML_REVIEW_LABEL[c.review_status]}</span>
                    </div>
                    <p className="mt-1 text-muted">
                      Dotazník: {c.questionnaire_received ? 'prijatý' : 'chýba'}. Totožnosť: {c.identity_verified ? `overená (${c.method ? AML_METHOD_LABEL[c.method] : 'bez spôsobu'})` : 'neoverená'}. Riziko: {AML_RISK_LABEL[c.risk]}.
                    </p>
                    {c.note && <p className="mt-1 text-muted">Poznámka: {c.note}</p>}
                    {c.reviewed_at && <p className="mt-1 text-muted">Posúdené {dateTime(c.reviewed_at)}{c.review_note ? `: ${c.review_note}` : ''}</p>}
                    {canEdit && !locked && <CheckForm mandateId={mandate.id} c={c} />}
                    {canEdit && (isAdmin || c.review_status === 'caka') && (
                      <form action={deleteAmlCheck} className="mt-2"><input type="hidden" name="id" value={mandate.id} /><input type="hidden" name="aid" value={c.id} /><Button type="submit" variant="quiet">Zmazať záznam</Button></form>
                    )}
                    {isAdmin && (
                      <form action={reviewAmlCheck} className="mt-3 flex flex-wrap items-end gap-2 border-t border-subtle pt-3">
                        <input type="hidden" name="id" value={mandate.id} /><input type="hidden" name="aid" value={c.id} />
                        <label htmlFor={`rn-${c.id}`} className="block"><span className="mb-1 block font-medium">Dôvod <span className="font-normal text-muted">(pri vysokom riziku a zamietnutí povinný)</span></span><input id={`rn-${c.id}`} name="note" maxLength={300} className={inputStyles} /></label>
                        {c.review_status !== 'schvaleny' && <Button type="submit" name="decision" value="schvaleny" variant="brand">Schváliť</Button>}
                        {c.review_status !== 'zamietnuty' && <Button type="submit" name="decision" value="zamietnuty" variant="secondary">Zamietnuť</Button>}
                        {c.review_status !== 'caka' && <Button type="submit" name="decision" value="caka" variant="quiet">Vrátiť na kontrolu</Button>}
                      </form>
                    )}
                  </li>
                );
              })}
            </ul>
            {canEdit && (
              <details className="mt-3 rounded-2xl border border-subtle bg-white p-4 shadow-card">
                <summary className="cursor-pointer font-semibold">Pridať {party === 'predavajuci' ? 'predávajúceho' : 'kupujúceho'}</summary>
                <CheckForm mandateId={mandate.id} party={party} />
              </details>
            )}
          </section>
        );
      })}
    </>
  );
}
