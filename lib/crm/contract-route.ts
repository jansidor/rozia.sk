import { companyLine } from '@/lib/crm/party-company';
import { NextResponse } from 'next/server';
import { requireStaff } from '@/lib/crm/session';
import { templateBytes } from '@/lib/crm/service';
import { TEMPLATES_BUCKET, isTemplatePath } from '@/lib/crm/templates';
import { DEFAULT_BROKER, TemplateError, contractKind, skBirthDate, skDate, contractTemplateCode, fillContractDocx, type ContractBroker, type ContractPlace } from '@/lib/crm/contract';
import { parseStoredLv } from '@/lib/crm/lv-stored';
import { eurWordsSk } from '@/lib/crm/reservation';
import { applyProperty } from '@/lib/crm/property-fields';
import { friendlyError } from '@/lib/crm/errors';
import { loadMandateOwners } from '@/lib/crm/owners';
import { loadWorksheetFacts } from '@/lib/crm/worksheet-facts';
import { isoDateOrNull } from '@/lib/crm/deadlines';

/**
 * Zmluva o sprostredkovaní vyplnená z náboru (GET /crm/nabory/<id>/zmluva/?druh=&miesto=&platnost=&podpis_v=&podpis_dna= alebo POST z formulára so zdrojmi, `FD`).
 * Nábor, klient a LV sa čítajú v mene používateľa (RLS: vlastný nábor alebo admin). Šablóna sa stiahne z privátneho bucketu
 * servisným kľúčom, vyplní sa v pamäti a vráti ako .docx. Nič sa neukladá; vygenerovanie ide do auditu (migrácia 0015).
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const asciiSlug = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'nabor';

interface Row {
  id: string; title: string; status: string; transaction: string; property_type: string | null; lv_no: string | null; parcel_no: string | null;
  area_m2: number | null; asking_price: number | null; commission_pct: number | null; anonymized_at: string | null;
  client: { full_name: string; phone: string | null; email: string | null; address: string | null; birth_date: string | null; is_placeholder?: boolean } | { full_name: string; phone: string | null; email: string | null; address: string | null; birth_date: string | null; is_placeholder?: boolean }[] | null;
}

interface BrokerRow {
  name: string; trade_name: string | null; legal_form: 'fo' | 'sro'; ico: string | null; street: string | null; zip: string | null;
  city: string | null; email: string | null; iban: string | null; register_note: string | null; vat_payer?: boolean | null;
}

async function currentBrokerLocal(supa: Awaited<ReturnType<typeof requireStaff>>['supa']): Promise<ContractBroker> {
  const { data } = await supa.rpc('contract_broker');
  const b = (Array.isArray(data) ? data[0] : data) as BrokerRow | null | undefined;
  if (!b?.name) return DEFAULT_BROKER;
  return {
    name: b.name, tradeName: b.trade_name, legalForm: b.legal_form === 'sro' ? 'sro' : 'fo', ico: b.ico, street: b.street, zip: b.zip,
    city: b.city, email: b.email, iban: b.iban, phone: null, registerNote: b.register_note,
    vatPayer: typeof b.vat_payer === 'boolean' ? b.vat_payer : null,
  };
}

const num = (v: string | undefined): number | null => { const x = Number((v ?? '').replace(/\s/g, '').replace(',', '.')); return Number.isFinite(x) && x > 0 ? x : null; };

export async function generateContract(request: Request, id: string, FD: Record<string, string> | null): Promise<Response> {
  const { supa } = await requireStaff('broker', 'admin');
  if (!UUID.test(id)) return NextResponse.redirect(new URL('/crm/nabory/', request.url), 303);
  const back = (msg: string) =>
    NextResponse.redirect(new URL(`/crm/nabory/${id}/zmluvy/?chyba=${encodeURIComponent(msg)}`, request.url), 303);

  const q = new URL(request.url).searchParams;
  const place: ContractPlace = (FD ? FD.place : q.get('miesto')) === 'v-priestoroch' ? 'v-priestoroch' : 'mimo-priestorov';
  const exclusive = (FD ? FD.kind : q.get('druh')) !== 'neexkluzivna';

  const { data } = await supa
    .from('mandates')
    .select('id, title, status, transaction, property_type, lv_no, parcel_no, area_m2, asking_price, commission_pct, anonymized_at, client:clients(full_name, phone, email, address, birth_date, is_placeholder)')
    .eq('id', id)
    .maybeSingle();
  if (!data) return back('Nábor neexistuje');
  const m = data as unknown as Row;
  const client = Array.isArray(m.client) ? m.client[0] : m.client;
  if (m.anonymized_at || !client) return back('Nábor je anonymizovaný');
  if (client.is_placeholder) return back('Najprv zmeňte majiteľa náboru z „Majiteľ neurčený“ na skutočného klienta (karta Strany).');
  if (m.status !== 'aktivny') return back('Nábor nie je aktívny');

  const variant = { transaction: m.transaction === 'prenajom' ? 'prenajom' as const : 'predaj' as const, place, exclusive };
  const code = contractTemplateCode(variant);
  const [{ data: tpl }, { data: lvRow }, owners, ws] = await Promise.all([
    supa.from('document_templates').select('storage_path, format').eq('code', code).order('version', { ascending: false }).limit(1).maybeSingle(),
    supa.from('mandate_lv').select('data').eq('mandate_id', id).maybeSingle(),
    loadMandateOwners(supa, id),
    loadWorksheetFacts(supa, id),
  ]);
  if (!tpl || tpl.format !== 'docx' || !isTemplatePath(tpl.storage_path)) return back('Šablóna tejto zmluvy v knižnici chýba. Dajte vedieť správcovi.');
  const bytes = await templateBytes(tpl.storage_path, process.env.CRM_TEMPLATES_BUCKET || TEMPLATES_BUCKET);
  if (!bytes) return back('Súbor šablóny sa nepodarilo načítať. Šablóny ešte možno nie sú nahraté. Dajte vedieť správcovi.');

  // Sprostredkovateľ = aktuálny vystavovateľ provízií (0028). Bez neho ostane Ján Sidor a ostatné údaje bodkované.
  const broker = await currentBrokerLocal(supa);

  // Popis nehnuteľnosti upravený vo formulári (obec, parcely, LV, súpisné číslo, mestská časť…); uložený LV sa nemení.
  let lv = parseStoredLv((lvRow as { data?: unknown } | null)?.data ?? null);
  const mandateData = { lvNo: m.lv_no, parcelNo: m.parcel_no, areaM2: m.area_m2 == null ? null : Number(m.area_m2) };
  let cityPart: string | null = null;
  if (FD) {
    const pr = applyProperty(contractKind(m.property_type), { lv, ws, mandate: mandateData }, FD);
    cityPart = pr.cityPart;
    if (pr.touched) { lv = pr.lv; if (pr.ws) { ws.street = pr.ws.street ?? ws.street; ws.number = pr.ws.number ?? ws.number; } }
  }

  // Poschodie bytu vybrané vo formulári (aj pri rozpore LV a pracovného listu).
  if (FD?.floor) { if (lv?.units[0]) lv.units[0].floor = FD.floor; ws.floor = FD.floor; }

  let out: ReturnType<typeof fillContractDocx>;
  try {
    out = fillContractDocx(bytes, {
      variant,
      broker,
      kind: contractKind(m.property_type),
      client: companyLine((k) => FD?.[k], 'seller1')
        ? { name: companyLine((k) => FD?.[k], 'seller1')!, company: true, address: (FD?.seller1_seat ?? '').trim() || null, phone: client.phone, email: client.email, birthDate: '–' }
        : {
          name: client.full_name, address: client.address ?? owners.client?.address ?? null, phone: client.phone, email: client.email,
          birthDate: skBirthDate(client.birth_date ?? owners.client?.birthDate ?? null),
        },
      coOwners: owners.others,
      ws,
      lv,
      mandate: mandateData,
      cityPart,
      formDriven: !!FD,
      servicesEur: FD ? num(FD.services) : null,
      commissionEur: FD ? num(FD.commission_eur) : null,
      commissionEurWords: FD && num(FD.commission_eur) != null ? eurWordsSk(num(FD.commission_eur)!) : null,
      askingPrice: FD ? num(FD.price) : m.asking_price == null ? null : Number(m.asking_price),
      commissionPct: FD ? num(FD.commission_pct) : m.commission_pct == null ? null : Number(m.commission_pct),
      validUntil: FD ? (FD.valid_until ?? null) : skDate(q.get('platnost')),
      signPlace: ((FD ? FD.sign_place : q.get('podpis_v')) ?? '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 60) || null,
      signDate: FD ? (FD.sign_date ?? null) : skDate(q.get('podpis_dna')),
    });
  } catch (e) {
    return back(e instanceof TemplateError ? e.message : 'Zmluvu sa nepodarilo vyplniť. Dajte vedieť správcovi.');
  }

  const { error } = await supa.rpc('log_contract_generated', { p_mandate: id, p_code: code });
  if (error) return back(friendlyError(error.message));
  // Koniec platnosti zmluvy sa zapíše ako termín náboru pre Kalendár (0049). Chyba nezablokuje stiahnutie dokumentu.
  const contractDue = FD ? isoDateOrNull(FD.valid_until_iso ?? null) : isoDateOrNull(q.get('platnost'));
  if (contractDue) {
    const { error: dlError } = await supa.rpc('set_mandate_deadline', { p_mandate: id, p_kind: 'sprostredkovanie', p_date: contractDue, p_label: null });
    if (dlError) console.error('deadline save failed:', dlError.message);
  }

  const name = `Dohoda-o-sprostredkovani-${variant.transaction === 'prenajom' ? 'prenajmu' : 'predaja'}-${asciiSlug(m.title)}.docx`;
  return new NextResponse(Buffer.from(out.bytes), {
    headers: {
      'content-type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'content-disposition': `attachment; filename="${name}"`,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}
