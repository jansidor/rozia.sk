import type { Metadata } from 'next';
import Link from '@/components/crm-link';
import { notFound } from 'next/navigation';
import { requireStaff } from '@/lib/crm/session';
import { Flash, PageTitle, dateTime, eur } from '@/components/crm-ui';
import { Button } from '@/components/ui/button';
import { inputStyles } from '@/components/ui/field';
import { FileList, UploadForm, type FileRow } from '@/components/mandate-documentation';
import { propertyTypeLabel, transactionLabel } from '@/lib/crm/mandate';
import { CONTRACT_KIND_LABEL, LEGAL_STATUS_LABEL, type ContractKind, type LegalStatus } from '@/lib/crm/legal';
import { legalStep } from '../../../actions';
import { MandateChannel } from '@/components/mandate-channel';
import type { ChannelMessage } from '@/lib/crm/channels';

export const metadata: Metadata = { title: 'Žiadosť o zmluvu' };
export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Detail {
  request_id: string; mandate_id: string; title: string; address: string | null; parcel_no: string | null; lv_no: string | null; property_type: string | null;
  transaction: string; asking_price: number | null; client_name: string | null; broker_name: string | null; contract_kind: ContractKind;
  instructions: string | null; status: LegalStatus; lawyer_id: string | null; lawyer_note: string | null; created_at: string; updated_at: string;
}

export default async function LegalDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; chyba?: string }> }) {
  const { id } = await params;
  const { ok, chyba } = await searchParams;
  if (!UUID.test(id)) notFound();
  const { supa, me } = await requireStaff('lawyer', 'admin');
  const { data } = await supa.rpc('legal_detail', { p_id: id });
  const d = (Array.isArray(data) ? data[0] : data) as Detail | undefined;
  if (!d) notFound();
  const { data: fileRows } = await supa.from('mandate_files').select('id, kind, original_name, size_bytes, note, uploaded_by, created_at').eq('mandate_id', d.mandate_id).order('created_at', { ascending: false }).limit(100);
  const files = (fileRows ?? []) as FileRow[];
  const backTo = `/crm/pravnik/${id}/`;
  const { data: chRows } = await supa.rpc('list_mandate_messages', { p_mandate: d.mandate_id, p_channel: 'pravnik' });
  const mine = me.role === 'lawyer' && d.lawyer_id === me.id && d.status === 'prevzate';
  const canTake = me.role === 'lawyer' && d.status === 'odoslane';
  const facts: [string, string | null][] = [
    ['Typ', `${propertyTypeLabel(d.property_type)}, ${transactionLabel(d.transaction).toLowerCase()}`],
    ['Adresa', d.address], ['Parcela', d.parcel_no], ['List vlastníctva', d.lv_no],
    ['Predajná cena', d.asking_price == null ? null : eur(Number(d.asking_price))],
    ['Klient', d.client_name], ['Maklér', d.broker_name],
  ];
  const names = new Map<string, string>();
  return (
    <>
      <p className="mb-2"><Link href="/crm/pravnik/" className="text-green-700 underline">← Žiadosti o zmluvy</Link></p>
      <PageTitle lead={`${CONTRACT_KIND_LABEL[d.contract_kind] ?? d.contract_kind} · ${LEGAL_STATUS_LABEL[d.status]} · odoslané ${dateTime(d.created_at)}`}>{d.title}</PageTitle>
      <Flash ok={ok} error={chyba} />

      <section className="mb-6 rounded-2xl border border-subtle bg-white p-4 shadow-card" aria-labelledby="udaje">
        <h2 id="udaje" className="text-lg font-semibold">Údaje na zmluvu</h2>
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2">
          {facts.map(([k, v]) => <div key={k}><dt className="text-base text-muted">{k}</dt><dd>{v || '–'}</dd></div>)}
        </dl>
        {d.instructions && <p className="mt-4 whitespace-pre-wrap rounded-xl bg-surface px-3 py-2"><span className="block text-base text-muted">Pokyny makléra</span>{d.instructions}</p>}
        {d.lawyer_note && <p className="mt-3 whitespace-pre-wrap rounded-xl bg-info-bg px-3 py-2"><span className="block text-base text-muted">Vaša poznámka</span>{d.lawyer_note}</p>}
      </section>

      <section id="dokumentacia" className="mb-6 scroll-mt-20 rounded-2xl border border-subtle bg-white p-4 shadow-card" aria-labelledby="dokumentacia-h">
        <h2 id="dokumentacia-h" className="text-lg font-semibold">Dokumentácia</h2>
        <FileList files={files} names={names} backTo={backTo} me={me.id} canDelete={(f) => mine && f.uploaded_by === me.id} />
        {mine && (<><h3 className="mt-5 font-semibold">Nahrať návrh zmluvy</h3><UploadForm mandateId={d.mandate_id} backTo={backTo} lawyer /></>)}
      </section>

      {canTake && (
        <form action={legalStep} className="mb-6">
          <input type="hidden" name="id" value={d.request_id} /><input type="hidden" name="action" value="take" /><input type="hidden" name="back" value={backTo} />
          <Button type="submit">Prevziať žiadosť</Button>
        </form>
      )}
      {mine && (
        <section className="mb-6 grid gap-4 rounded-2xl border border-subtle bg-white p-4 shadow-card sm:grid-cols-2" aria-labelledby="kroky">
          <h2 id="kroky" className="text-lg font-semibold sm:col-span-2">Dokončiť</h2>
          <form action={legalStep} className="space-y-3">
            <input type="hidden" name="id" value={d.request_id} /><input type="hidden" name="action" value="complete" /><input type="hidden" name="back" value={backTo} />
            <label htmlFor="done-note" className="block text-base font-medium">Poznámka k zmluve (nepovinné)</label>
            <textarea id="done-note" name="note" rows={2} maxLength={2000} className={inputStyles} />
            <Button type="submit">Označiť ako vypracovanú</Button>
            <p className="text-base text-muted">Najprv nahrajte návrh zmluvy.</p>
          </form>
          <form action={legalStep} className="space-y-3">
            <input type="hidden" name="id" value={d.request_id} /><input type="hidden" name="action" value="return" /><input type="hidden" name="back" value={backTo} />
            <label htmlFor="ret-note" className="block text-base font-medium">Čo chýba (povinné)</label>
            <textarea id="ret-note" name="note" rows={2} required maxLength={2000} className={inputStyles} />
            <Button type="submit" variant="secondary">Vrátiť makléra na doplnenie</Button>
          </form>
        </section>
      )}
      <div id="kanal-pravnik" className="mt-6 scroll-mt-24">
        <MandateChannel mandateId={d.mandate_id} channel="pravnik" title="Správy s maklérom" hint="Pýtajte sa makléra na podklady alebo mu odkážte, čo chýba. Maklér dostane upozornenie." messages={(chRows ?? []) as ChannelMessage[]} back={backTo} />
      </div>
    </>
  );
}
