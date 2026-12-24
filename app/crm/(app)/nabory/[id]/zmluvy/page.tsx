import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireStaff } from '@/lib/crm/session';
import { Flash, PageTitle, one } from '@/components/crm-ui';
import { PreSignCheck } from '@/components/presign-check';
import { ContractForm } from '@/components/contract-form';
import { ExtraDocsForm, HandoverForm, LeaseForm, PurchaseForm, ReservationForm } from '@/components/document-forms';
import { contractCheck } from '@/lib/crm/precheck';
import { parseStoredLv } from '@/lib/crm/lv';
import { loadMandateOwners } from '@/lib/crm/owners';
import { loadWorksheetFacts } from '@/lib/crm/worksheet-facts';
import { skBirthDate } from '@/lib/crm/contract';
import { propertyKind } from '@/lib/crm/reservation';
import { splitBirthName } from '@/lib/crm/doc-route';
import { purchaseBlocks } from '@/lib/crm/purchase';
import { leaseBlocks, isLeaseKind } from '@/lib/crm/lease';
import { extraBlocks, type ExtraDoc } from '@/lib/crm/extra-docs';
import { DRAFT_NOTICE, GEN_GROUPS, generatorDocs, readinessText, type GenDoc } from '@/lib/crm/doc-generator';

export const metadata: Metadata = { title: 'Generátor zmlúv' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const todayIso = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Bratislava' }).format(new Date());

interface Row {
  id: string; title: string; status: string; transaction: string; property_type: string | null; lv_no: string | null; parcel_no: string | null;
  area_m2: number | null; asking_price: number | null; anonymized_at: string | null;
  client: { full_name: string; phone: string | null; email: string | null; address: string | null; birth_date: string | null } | { full_name: string; phone: string | null; email: string | null; address: string | null; birth_date: string | null }[] | null;
}

export default async function ContractGeneratorPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ chyba?: string }> }) {
  const { id } = await params;
  const { chyba } = await searchParams;
  if (!UUID.test(id)) notFound();
  const { supa } = await requireStaff('broker', 'admin');

  const { data } = await supa.from('mandates')
    .select('id, title, status, transaction, property_type, lv_no, parcel_no, area_m2, asking_price, anonymized_at, client:clients(full_name, phone, email, address, birth_date)')
    .eq('id', id).maybeSingle();
  if (!data) notFound();
  const m = data as unknown as Row;
  const client = one(m.client);
  const back = <p className="mb-2"><Link href={`/crm/nabory/${id}/`} className="text-green-700 underline">← {m.title}</Link></p>;
  if (m.anonymized_at || !client || m.status !== 'aktivny') {
    return <>{back}<PageTitle>Generátor zmlúv</PageTitle><p>Dokumenty sa generujú len pre aktívny nábor, ktorý nie je anonymizovaný.</p></>;
  }

  const [{ data: lvRow }, owners, ws] = await Promise.all([
    supa.from('mandate_lv').select('data').eq('mandate_id', id).maybeSingle(),
    loadMandateOwners(supa, id),
    loadWorksheetFacts(supa, id),
  ]);
  const lv = parseStoredLv((lvRow as { data?: unknown } | null)?.data ?? null);
  const kind = propertyKind(m.property_type);
  const mandate = { lvNo: m.lv_no, parcelNo: m.parcel_no, areaM2: m.area_m2 == null ? null : Number(m.area_m2) };
  const price = m.asking_price == null ? null : Number(m.asking_price);
  const seller = { ...splitBirthName(client.full_name), address: client.address ?? owners.client?.address ?? null, phone: client.phone, email: client.email, birthDate: skBirthDate(client.birth_date ?? owners.client?.birthDate ?? null) };
  const coSellers = owners.others.map((o) => ({ ...splitBirthName(o.name), address: o.address, phone: null, email: null, birthDate: skBirthDate(o.birthDate) }));

  const check = m.transaction === 'predaj' ? contractCheck({
    kind: m.property_type,
    client: { name: client.full_name, address: seller.address, birthDate: client.birth_date ?? owners.client?.birthDate ?? null, phone: client.phone, email: client.email },
    mandate: { ...mandate, price }, lv,
    owners: [owners.client, ...owners.others].filter((o) => o != null).map((o) => ({ share: null, address: o!.address, birthDate: o!.birthDate })),
    worksheet: { street: ws.street, number: ws.number, area: ws.area }, now: new Date(),
  }) : null;

  const docs = generatorDocs(m.transaction, kind);
  const ready = new Map<string, string>();
  const people = [seller, ...coSellers];
  if (kind && m.transaction === 'predaj') {
    const p = purchaseBlocks({ kind, sellers: people, lv, ws, mandate, price, deposit: null, payment: 'uschova', signPlace: null, signDate: null });
    ready.set('kupna', readinessText(p.filled, p.manual));
    (['plnomocenstvo-energie', 'plnomocenstvo-prevod', 'obhliadka', 'upi'] as ExtraDoc[]).forEach((doc) => {
      const e = extraBlocks({ doc, kind, seller, coSellers, lv, mandate, address: null, ws, signPlace: null, signDate: null });
      ready.set(doc, readinessText(e.filled, e.manual));
    });
  }
  if (isLeaseKind(kind) && m.transaction === 'prenajom') {
    const l = leaseBlocks({ kind, landlords: people, lv, ws, mandate, rent: price, services: null, deposit: null, start: null, end: null, signPlace: null, signDate: null });
    ready.set('najom', readinessText(l.filled, l.manual));
  }

  const today = todayIso();
  const form = (d: GenDoc) => {
    switch (d.id) {
      case 'zmluva': return <ContractForm id={id} transaction={m.transaction} today={today} />;
      case 'rezervacia': return <ReservationForm id={id} today={today} />;
      case 'kupna': return <PurchaseForm id={id} today={today} price={price} />;
      case 'najom': return <LeaseForm id={id} today={today} rent={price} />;
      case 'protokol': return <HandoverForm id={id} today={today} />;
      default: return null;
    }
  };
  const hasExtra = docs.some((d) => d.group === 'ostatne');

  return (
    <>
      {back}
      <PageTitle lead="Vyberte dokument, Rozia ho vyplní z klienta, náboru, LV a pracovného listu. Čo nevie, ostane bodkované na ručné doplnenie.">Generátor zmlúv: {m.title}</PageTitle>
      <Flash error={chyba} />
      {check && <PreSignCheck items={check} />}
      <p className="mb-4 rounded-xl bg-warning-bg px-4 py-3 text-base">{DRAFT_NOTICE} Označené dokumenty majú návrh uvedený aj na hlavičke Wordu.</p>
      {(['sprostredkovanie', 'rezervacia', 'zmluva', 'odovzdanie'] as const).map((g) => {
        const list = docs.filter((d) => d.group === g);
        if (!list.length) return null;
        return (
          <section key={g} className="mb-6" aria-labelledby={`g-${g}`}>
            <h2 id={`g-${g}`} className="text-lg font-semibold">{GEN_GROUPS[g]}</h2>
            {list.map((d) => (
              <div key={d.id}>
                {d.draft && <p className="mt-3 text-base"><strong>Návrh</strong> – čaká na schválenie právnikom.{ready.get(d.id) ? ` ${ready.get(d.id)}` : ''}</p>}
                {form(d)}
              </div>
            ))}
          </section>
        );
      })}
      {hasExtra && (
        <section className="mb-6" aria-labelledby="g-ostatne">
          <h2 id="g-ostatne" className="text-lg font-semibold">{GEN_GROUPS.ostatne}</h2>
          <ul className="mt-2 list-disc pl-6 text-base">
            {docs.filter((d) => d.group === 'ostatne').map((d) => <li key={d.id}>{d.title}. {ready.get(d.id)}</li>)}
          </ul>
          <ExtraDocsForm id={id} today={today} />
        </section>
      )}
      <p className="text-base text-muted">Potrebujete zmluvu mimo tohto zoznamu? Pošlite žiadosť právnikovi v <Link href={`/crm/nabory/${id}/?zalozka=dokumentacia`} className="text-green-700 underline">Dokumentácii náboru</Link>.</p>
    </>
  );
}
