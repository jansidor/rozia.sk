import type { Metadata } from 'next';
import Link from '@/components/crm-link';
import { notFound } from 'next/navigation';
import { requireStaff } from '@/lib/crm/session';
import { Flash, PageTitle, one } from '@/components/crm-ui';
import { PreSignCheck } from '@/components/presign-check';
import { ContractList } from '@/components/contract-list';
import { contractCheck } from '@/lib/crm/precheck';
import { parseStoredLv } from '@/lib/crm/lv-stored';
import { loadMandateOwners } from '@/lib/crm/owners';
import { loadWorksheetFacts } from '@/lib/crm/worksheet-facts';
import { roomsSk, skBirthDate } from '@/lib/crm/contract';
import { propertyKind } from '@/lib/crm/reservation';
import { currentBroker, splitBirthName } from '@/lib/crm/doc-route';
import { purchaseBlocks } from '@/lib/crm/purchase';
import { leaseBlocks, isLeaseKind } from '@/lib/crm/lease';
import { extraBlocks, type ExtraDoc } from '@/lib/crm/extra-docs';
import { buildRows, isDocKey, type DocKey } from '@/lib/crm/doc-fields';
import { describeProperty } from '@/lib/crm/reservation';
import { generatorDocs, readinessText } from '@/lib/crm/doc-generator';
import { MandateInputs, type InputRow } from '@/components/mandate-inputs';
import { OwnersFromLv } from '@/components/owners-from-lv';

export const metadata: Metadata = { title: 'Zmluvy a dokumenty' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const todayIso = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Bratislava' }).format(new Date());

interface Row {
  address: string | null; broker_id: string;
  id: string; title: string; status: string; transaction: string; property_type: string | null; lv_no: string | null; parcel_no: string | null;
  area_m2: number | null; asking_price: number | null; commission_pct: number | null; anonymized_at: string | null;
  client: { full_name: string; is_company?: boolean | null; company_name?: string | null; ico?: string | null; phone: string | null; email: string | null; address: string | null; birth_date: string | null } | { full_name: string; is_company?: boolean | null; company_name?: string | null; ico?: string | null; phone: string | null; email: string | null; address: string | null; birth_date: string | null }[] | null;
}

export default async function ContractGeneratorPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ chyba?: string }> }) {
  const { id } = await params;
  const { chyba } = await searchParams;
  if (!UUID.test(id)) notFound();
  const { supa } = await requireStaff('broker', 'admin');

  const { data } = await supa.from('mandates')
    .select('id, title, status, transaction, property_type, address, broker_id, lv_no, parcel_no, area_m2, asking_price, commission_pct, anonymized_at, client:clients(full_name, is_company, company_name, ico, phone, email, address, birth_date)')
    .eq('id', id).maybeSingle();
  if (!data) notFound();
  const m = data as unknown as Row;
  const client = one(m.client);
  const back = <p className="mb-2"><Link href={`/crm/nabory/${id}/`} className="text-green-700 underline">← {m.title}</Link></p>;
  if (m.anonymized_at || !client || m.status !== 'aktivny') {
    return <>{back}<PageTitle>Zmluvy a dokumenty</PageTitle><p>Dokumenty sa generujú len pre aktívny nábor, ktorý nie je anonymizovaný.</p></>;
  }

  const [{ data: lvRow }, owners, ws, broker, { data: repRow }, { data: dealRow }, { data: dueRow }, { data: savedRow }] = await Promise.all([
    supa.from('mandate_lv').select('data').eq('mandate_id', id).maybeSingle(),
    loadMandateOwners(supa, id),
    loadWorksheetFacts(supa, id),
    currentBroker(supa),
    supa.from('staff').select('full_name').eq('id', m.broker_id).maybeSingle(),
    supa.from('deal_commissions').select('sale_price').eq('mandate_id', id).maybeSingle(),
    supa.from('mandate_deadlines').select('due_date').eq('mandate_id', id).eq('kind', 'kupna').maybeSingle(),
    supa.from('mandate_doc_data').select('data').eq('mandate_id', id).maybeSingle(),
  ]);
  const savedRaw = (savedRow as { data?: unknown } | null)?.data;
  const saved: Record<string, string> = {};
  if (savedRaw && typeof savedRaw === 'object') for (const [k, v] of Object.entries(savedRaw)) if (typeof v === 'string' && v) saved[k] = v;
  const brokerRep = (repRow as { full_name?: string } | null)?.full_name ?? null;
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
      const e = extraBlocks({ doc, kind, seller, coSellers, lv, mandate, address: [ws.street, ws.number].filter(Boolean).join(' ') || m.address || null, ws, broker, brokerRep, signPlace: null, signDate: null });
      ready.set(doc, readinessText(e.filled, e.manual));
    });
  }
  if (isLeaseKind(kind) && m.transaction === 'prenajom') {
    const l = leaseBlocks({ kind, landlords: people, lv, ws, mandate, rent: price, services: null, deposit: null, start: null, end: null, signPlace: null, signDate: null });
    ready.set('najom', readinessText(l.filled, l.manual));
  }

  const today = todayIso();
  // Čo Rozia dopĺňa sama (klient, LV, kancelária): maklér to vidí s pôvodom a opraví v karte Strany alebo pri LV.
  const auto = [
    ...people.map((p, i) => ({
      label: people.length > 1 ? `Vlastník ${i + 1}` : 'Vlastník (klient)',
      value: [p.name, p.address, p.birthDate && `nar. ${p.birthDate}`, p.phone, p.email].filter(Boolean).join(', ') || 'chýba',
      source: i === 0 ? 'od klienta' : 'z LV',
    })),
    { label: 'Nehnuteľnosť', value: describeProperty({ lv, kind, mandate, address: [ws.street, ws.number].filter(Boolean).join(' ') || m.address || null }) ?? 'chýba', source: 'z LV a pracovného listu' },
    { label: 'Sprostredkovateľ', value: [broker.tradeName ?? broker.name, broker.ico && `IČO ${broker.ico}`, brokerRep && `maklér ${brokerRep}`].filter(Boolean).join(', '), source: 'z kancelárie' },
  ];
  // Polia zmlúv so zdrojmi: čo Rozia už vie (LV, pracovný list, nábor, obchod), zvyšok doplní hlas alebo maklér vo formulári.
  const fill: Record<string, ReturnType<typeof buildRows>> = {};
  for (const g of docs) {
    if (!isDocKey(g.id)) continue;
    fill[g.id] = buildRows({
      doc: g.id as DocKey, todayIso: today, askingPrice: price,
      salePrice: (dealRow as { sale_price?: number | null } | null)?.sale_price == null ? null : Number((dealRow as { sale_price: number }).sale_price),
      areaMandate: mandate.areaM2, areaWorksheet: ws.area ?? null, floorLv: lv?.units[0]?.floor ?? null, floorWorksheet: ws.floor ?? null, lv, contractDue: (dueRow as { due_date?: string } | null)?.due_date ?? null,
      brokerCity: broker.city, sellerCount: people.length, sellerNames: people.map((p) => p.name), kind, transaction: m.transaction,
      commissionPct: m.commission_pct == null ? null : Number(m.commission_pct),
      ws, mandateLvNo: m.lv_no, mandateParcel: m.parcel_no,
      sellerCompany: client.is_company && client.company_name ? { name: client.company_name, ico: client.ico ?? null, seat: client.address ?? null } : null,
      flatDesc: ws.rooms || ws.extras ? [ws.rooms ? roomsSk(ws.rooms) : null, ws.extras].filter(Boolean).join(', ') : null,
    });
  }
  const skD = (iso: string | null | undefined) => (iso && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split('-').reverse().map(Number).join('. ') : null);
  const hasWs = [ws.street, ws.number, ws.rooms, ws.floor, ws.area, ws.extras].filter((x) => x != null).length;
  const wsMissing = [!ws.street && 'ulica', !ws.number && 'číslo', !ws.rooms && kind !== 'pozemok' && 'izby', !ws.area && kind !== 'pozemok' && 'plocha'].filter(Boolean) as string[];
  const savedBuyer = saved.buyer_name || saved.buyer_company || saved.tenant_name || saved.tenant_company;
  const inputs: InputRow[] = [
    !lv
      ? { label: 'List vlastníctva (LV)', state: 'missing', text: 'Nie je nahraný. Bez neho ostanú prázdne obec, parcely, číslo LV, byt a spoluvlastníci.', href: '#nahrat-lv', cta: 'Nahrať LV' }
      : lv.encumbrances === undefined
        ? { label: 'List vlastníctva (LV)', state: 'warn', text: `LV ${lv.lvNo ?? ''} je uložený, ale bez údajov o ťarchách (nahratý skôr). Nahrajte ho znova, ťarchy sa vpíšu do zmlúv.`, href: '#nahrat-lv', cta: 'Nahrať znova' }
        : { label: 'List vlastníctva (LV)', state: 'ok', text: `LV ${lv.lvNo ?? ''}${skD(lv.asOf) ? `, stav k ${skD(lv.asOf)}` : ''}${lv.encumbrances.length ? `, ťarchy: ${lv.encumbrances.length}` : ', bez ťarchy'}.` },
    hasWs === 0
      ? { label: 'Pracovný list', state: 'missing', text: 'Nie je vyplnený. Z neho sa berie ulica, číslo, izby, poschodie, výmera a príslušenstvo bytu alebo domu.', href: `/crm/nabory/${id}/pracovny-list/`, cta: 'Vyplniť pracovný list' }
      : wsMissing.length
        ? { label: 'Pracovný list', state: 'warn', text: `Chýba: ${wsMissing.join(', ')}.`, href: `/crm/nabory/${id}/pracovny-list/`, cta: 'Doplniť' }
        : { label: 'Pracovný list', state: 'ok', text: 'Adresa, izby a plocha sú vyplnené.', href: `/crm/nabory/${id}/pracovny-list/`, cta: 'Otvoriť' },
    !seller.address || !seller.birthDate || (lv?.ownerCount ?? 1) > people.length
      ? { label: m.transaction === 'prenajom' ? 'Prenajímateľ (klient)' : 'Predávajúci (klient)', state: 'warn', text: [!seller.address && 'chýba adresa', !seller.birthDate && 'chýba dátum narodenia', (lv?.ownerCount ?? 1) > people.length && `na LV je ${lv?.ownerCount} vlastníkov, v nábore ${people.length}`].filter(Boolean).join(', ') + '. Doplní ich nahratie LV alebo karta klienta.', href: `/crm/nabory/${id}/?zalozka=strany`, cta: 'Karta klienta' }
      : { label: m.transaction === 'prenajom' ? 'Prenajímateľ (klient)' : 'Predávajúci (klient)', state: 'ok', text: `${seller.name}${people.length > 1 ? ` a ďalší (${people.length} spolu)` : ''}: adresa a dátum narodenia sú.` },
    savedBuyer
      ? { label: m.transaction === 'prenajom' ? 'Nájomca' : 'Kupujúci', state: 'ok', text: `${saved.buyer_company || saved.buyer_name || saved.tenant_company || saved.tenant_name} je uložený z predošlého dokumentu a ponúkne sa v ďalších.` }
      : { label: m.transaction === 'prenajom' ? 'Nájomca' : 'Kupujúci', state: 'missing', text: 'Zadajte ho raz (z klientov, z fotky občianskeho alebo hlasom) pri prvom dokumente. Uloží sa k náboru a ďalšie dokumenty ho prevezmú. Rodné číslo a doklad sa nikdy neukladajú.' },
  ];
  return (
    <div className="pb-24">
      {back}
      <PageTitle lead="Všetky zmluvy a dokumenty tohto náboru pod sebou. Pri každom kliknite na Vytvoriť, upravte možnosti a stiahnite Word. Čo Rozia nevie, ostane bodkované.">Zmluvy a dokumenty: {m.title}</PageTitle>
      <Flash error={chyba} />
      <MandateInputs rows={inputs}>
        <div id="nahrat-lv" className="scroll-mt-20"><OwnersFromLv id={id} collapsed /></div>
      </MandateInputs>
      <ContractList id={id} docs={docs} ready={Object.fromEntries(ready)} transaction={m.transaction} today={today} price={price} fill={fill} sellers={people.length} auto={auto} saved={saved} />
      {check && (
        <details className="mb-6 rounded-2xl border border-subtle bg-white p-4">
          <summary className="min-h-11 cursor-pointer text-lg font-semibold">Kontrola pred podpisom ({check.filter((c) => c.level !== 'ok').length} upozornení)</summary>
          <div className="mt-3"><PreSignCheck items={check} /></div>
        </details>
      )}
      <p className="text-base text-muted">Potrebujete zmluvu mimo tohto zoznamu? Pošlite žiadosť právnikovi v <Link href={`/crm/nabory/${id}/?zalozka=dokumentacia`} className="text-green-700 underline">Dokumentácii náboru</Link>.</p>
    </div>
  );
}
