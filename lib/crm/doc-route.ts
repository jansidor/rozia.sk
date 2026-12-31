import { NextResponse } from 'next/server';
import { requireStaff } from '@/lib/crm/session';
import { templateBytes } from '@/lib/crm/service';
import { TEMPLATES_BUCKET, isTemplatePath } from '@/lib/crm/templates';
import { DEFAULT_BROKER, TemplateError, skBirthDate, skDate, type ContractBroker } from '@/lib/crm/contract';
import { loadWorksheetFacts } from '@/lib/crm/worksheet-facts';
import { loadMandateOwners } from '@/lib/crm/owners';
import { HANDOVER_CODE, fillHandoverDocx, fillReservationDocx, propertyKind, reservationTemplateCode, type ReservationModel } from '@/lib/crm/reservation';
import { parseStoredLv } from '@/lib/crm/lv-stored';
import { applyProperty } from '@/lib/crm/property-fields';
import { extraBlocks, extraDocCode, isExtraDoc } from '@/lib/crm/extra-docs';
import { purchaseBlocks, purchaseDocx, purchaseTemplateCode, type FeePayer, type PaymentMode } from '@/lib/crm/purchase';
import { leaseBlocks, leaseTemplateCode, isLeaseKind } from '@/lib/crm/lease';
import { friendlyError } from '@/lib/crm/errors';
import { isoDateOrNull } from '@/lib/crm/deadlines';

/**
 * Rezervačná dohoda a preberací protokol vyplnené z náboru (/crm/nabory/<id>/rezervacia/ a /protokol/). Rovnaký postup ako zmluva o sprostredkovaní:
 * nábor, klient a LV sa čítajú v mene používateľa (RLS), šablóna sa stiahne servisným kľúčom, vyplní sa v pamäti a vráti ako .docx.
 * Nič sa neukladá; vygenerovanie ide do auditu (log_document_generated, migrácia 0031).
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const asciiSlug = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'nabor';
const cleanText = (v: string | null) => (v ?? '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 60) || null;
/** „Vzorová Eva r. Rodná“ (zápis z LV) → meno a rodné priezvisko zvlášť. */
export function splitBirthName(full: string): { name: string; birthName: string | null } {
  const m = full.match(/^(.*?)\s+r\.\s+(.+)$/);
  return m ? { name: m[1]!.trim(), birthName: m[2]!.trim() } : { name: full, birthName: null };
}
/**
 * „3000“, „3 000,50“, „125.000“, „125,000“, „1.250.000,50“ → číslo; neplatné alebo záporné → null.
 * Bodka alebo čiarka s presne tromi číslicami za sebou je oddeľovač tisícov (euro má najviac dve desatinné miesta), inak by sa „125.000“
 * v zmluve prečítalo ako 125 EUR.
 */
export function parseEuro(v: string | null): number | null {
  let t = (v ?? '').replace(/[\s\u00a0]/g, '');
  if (!/^\d[\d.,]*$/.test(t)) return null;
  const lastDot = t.lastIndexOf('.'), lastComma = t.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) {
    // Obe naraz: posledný znak je desatinný, ten druhý oddeľuje tisíce.
    const dec = Math.max(lastDot, lastComma);
    t = t.slice(0, dec).replace(/[.,]/g, '') + '.' + t.slice(dec + 1);
  } else if (lastDot >= 0 || lastComma >= 0) {
    const sep = lastDot >= 0 ? '.' : ',';
    const parts = t.split(sep);
    const thousands = parts.length > 2 || (parts[1]!.length === 3 && parts[0]!.length <= 3);
    t = thousands ? parts.join('') : `${parts[0]}.${parts[1]}`;
  }
  const n = Number(t);
  return Number.isFinite(n) && n > 0 && n < 1e9 ? Math.round(n * 100) / 100 : null;
}

/** Výmera v m²: čiarka aj bodka sú desatinné („58,125“ = 58,125 m², nie 58 125), medzery oddeľujú tisíce. */
export function parseArea(v: string | null): number | null {
  const t = (v ?? '').replace(/[\s\u00a0]/g, '').replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return n > 0 && n < 1e7 ? Math.round(n * 1000) / 1000 : null;
}

interface Row {
  id: string; title: string; status: string; transaction: string; property_type: string | null; address?: string | null; lv_no: string | null; parcel_no: string | null;
  area_m2: number | null; asking_price: number | null; anonymized_at: string | null; broker_id: string;
  client: { full_name: string; phone: string | null; email: string | null; address: string | null; birth_date: string | null; is_placeholder?: boolean } | { full_name: string; phone: string | null; email: string | null; address: string | null; birth_date: string | null; is_placeholder?: boolean }[] | null;
}
interface BrokerRow {
  name: string; trade_name: string | null; legal_form: 'fo' | 'sro'; ico: string | null; street: string | null; zip: string | null;
  city: string | null; email: string | null; iban: string | null; register_note: string | null; vat_payer?: boolean | null;
}

export async function currentBroker(supa: Awaited<ReturnType<typeof requireStaff>>['supa']): Promise<ContractBroker> {
  const { data } = await supa.rpc('contract_broker');
  const b = (Array.isArray(data) ? data[0] : data) as BrokerRow | null | undefined;
  if (!b?.name) return DEFAULT_BROKER;
  return {
    name: b.name, tradeName: b.trade_name, legalForm: b.legal_form === 'sro' ? 'sro' : 'fo', ico: b.ico, street: b.street, zip: b.zip,
    city: b.city, email: b.email, iban: b.iban, phone: null, registerNote: b.register_note,
    vatPayer: typeof b.vat_payer === 'boolean' ? b.vat_payer : null,
  };
}

/** Hodnoty z formulára so zdrojmi (POST /zmluvy/vytvorit): `fields` podľa doc-fields.ts (dátumy „d. m. rrrr“), `dok` pre ďalšie dokumenty. */
export interface GenerateOpts { fields: Record<string, string>; dok?: string }

export async function generate(request: Request, id: string, mode: 'rezervacia' | 'protokol' | 'kupna' | 'extra' | 'najom', opts?: GenerateOpts): Promise<Response> {
  const { supa } = await requireStaff('broker', 'admin');
  if (!UUID.test(id)) return NextResponse.redirect(new URL('/crm/nabory/', request.url), 303);
  const back = (msg: string) => NextResponse.redirect(new URL(`/crm/nabory/${id}/zmluvy/?chyba=${encodeURIComponent(msg)}`, request.url), 303);
  const q = new URL(request.url).searchParams;
  const FD = opts?.fields ?? null;

  const { data } = await supa
    .from('mandates')
    .select('id, title, status, transaction, property_type, address, lv_no, parcel_no, area_m2, asking_price, anonymized_at, broker_id, client:clients(full_name, phone, email, address, birth_date, is_placeholder)')
    .eq('id', id)
    .maybeSingle();
  if (!data) return back('Nábor neexistuje');
  const m = data as unknown as Row;
  const client = Array.isArray(m.client) ? m.client[0] : m.client;
  if (m.anonymized_at || !client) return back('Nábor je anonymizovaný');
  if (client.is_placeholder) return back('Najprv zmeňte majiteľa náboru z „Majiteľ neurčený“ na skutočného klienta (karta Strany).');
  if (m.status !== 'aktivny') return back('Nábor nie je aktívny');
  if (mode === 'najom') {
    if (m.transaction !== 'prenajom') return back('Nájomná zmluva je len pre prenájom.');
  } else if (m.transaction !== 'predaj') return back('Rezervačná dohoda, kúpna zmluva a preberací protokol sú len pre predaj.');

  const kind = propertyKind(m.property_type);
  const model: ReservationModel = (FD ? FD.model : q.get('druh')) === 'trojdohoda' ? 'trojdohoda' : 'express';
  if (mode === 'rezervacia' && !kind) return back('Pre tento typ nehnuteľnosti nemáme šablónu rezervačnej dohody (len byt, dom, pozemok, stavba).');
  if (mode === 'kupna' && !kind) return back('Pre tento typ nehnuteľnosti nemáme kúpnu zmluvu (len byt, dom, pozemok, stavba).');
  if (mode === 'najom' && !isLeaseKind(kind)) return back('Nájomnú zmluvu máme pre byt, dom a stavbu.');
  const dokName = opts?.dok ?? q.get('dok');
  const extra = mode === 'extra' && isExtraDoc(dokName ?? null) ? (dokName as Parameters<typeof extraDocCode>[0]) : null;
  if (mode === 'extra' && !extra) return back('Neznámy dokument.');
  const code = mode === 'najom' ? leaseTemplateCode(kind!) : extra ? extraDocCode(extra) : mode === 'kupna' ? purchaseTemplateCode(kind!) : mode === 'rezervacia' ? reservationTemplateCode(model, kind!) : HANDOVER_CODE;

  const [{ data: tpl }, { data: lvRow }, owners, ws] = await Promise.all([
    mode === 'kupna' || mode === 'extra' || mode === 'najom'
      ? Promise.resolve({ data: null })
      : supa.from('document_templates').select('storage_path, format').eq('code', code).order('version', { ascending: false }).limit(1).maybeSingle(),
    supa.from('mandate_lv').select('data').eq('mandate_id', id).maybeSingle(),
    loadMandateOwners(supa, id),
    loadWorksheetFacts(supa, id),
  ]);
  if (mode !== 'kupna' && mode !== 'extra' && mode !== 'najom' && (!tpl || tpl.format !== 'docx' || !isTemplatePath(tpl.storage_path))) {
    return back(model === 'express' && kind === 'stavba' && mode === 'rezervacia' ? 'Expres dohoda pre stavbu neexistuje, použite trojdohodu.' : 'Šablóna tohto dokumentu v knižnici chýba. Dajte vedieť správcovi.');
  }
  const bytes = mode === 'kupna' || mode === 'extra' || mode === 'najom' ? new Uint8Array() : await templateBytes(tpl!.storage_path, process.env.CRM_TEMPLATES_BUCKET || TEMPLATES_BUCKET);
  if (!bytes) return back('Súbor šablóny sa nepodarilo načítať. Dajte vedieť správcovi.');

  let lv = parseStoredLv((lvRow as { data?: unknown } | null)?.data ?? null);
  const mandate = { lvNo: m.lv_no, parcelNo: m.parcel_no, areaM2: m.area_m2 == null ? null : Number(m.area_m2) };
  const seller = {
    ...splitBirthName(client.full_name), address: client.address ?? owners.client?.address ?? null, phone: client.phone, email: client.email,
    birthDate: skBirthDate(client.birth_date ?? owners.client?.birthDate ?? null),
  };
  const coSellers = owners.others.map((o) => ({ ...splitBirthName(o.name), address: o.address, phone: null, email: null, birthDate: skBirthDate(o.birthDate) }));
  const signPlace = FD ? cleanText(FD.sign_place ?? null) : cleanText(q.get('podpis_v'));
  const signDate = FD ? (FD.sign_date ?? null) : skDate(q.get('podpis_dna'));
  const fd = (k: string) => FD?.[k] ?? null;
  // Popis nehnuteľnosti upravený vo formulári (obec, parcely, LV, súpisné číslo…): generátory čítajú výsledný LV, uložený LV sa nemení.
  if (FD) {
    const pr = applyProperty(kind, { lv, ws, mandate }, FD);
    if (pr.touched) { lv = pr.lv; if (pr.ws) { ws.street = pr.ws.street ?? ws.street; ws.number = pr.ws.number ?? ws.number; } }
  }
  // Výmera z formulára (po vyriešení konfliktu náboru a pracovného listu) má prednosť.
  const areaForm = FD ? parseArea(fd('area')) : null;
  if (areaForm != null) { mandate.areaM2 = areaForm; if (ws) ws.area = areaForm; }
  // Poschodie bytu vybrané pri rozpore LV a pracovného listu.
  const floorForm = FD ? fd('floor') : null;
  if (floorForm) { if (lv?.units[0]) lv.units[0].floor = floorForm; if (ws) ws.floor = floorForm; }

  let out: { bytes: Uint8Array; filled: string[]; warnings: string[] };
  try {
    if (mode === 'rezervacia') {
      const [broker, { data: rep }] = await Promise.all([currentBroker(supa), supa.from('staff').select('full_name').eq('id', m.broker_id).maybeSingle()]);
      out = fillReservationDocx(bytes, {
        model, kind: kind!, broker, brokerRep: (rep as { full_name?: string } | null)?.full_name ?? null, seller, coSellers, lv, ws, mandate,
        price: FD ? parseEuro(fd('price')) : m.asking_price == null ? null : Number(m.asking_price), deposit: FD ? parseEuro(fd('deposit')) : parseEuro(q.get('zaloha')),
        deadline: FD ? fd('deadline') : skDate(q.get('termin')), signPlace, signDate, fields: FD ?? undefined,
      });
    } else if (mode === 'extra') {
      const [broker, { data: rep }] = await Promise.all([currentBroker(supa), supa.from('staff').select('full_name').eq('id', m.broker_id).maybeSingle()]);
      const { blocks } = extraBlocks({
        doc: extra!, kind, seller, coSellers, lv, mandate, address: [ws.street, ws.number].filter(Boolean).join(' ') || m.address || null, ws,
        broker, brokerRep: (rep as { full_name?: string } | null)?.full_name ?? null, signPlace, signDate, fields: FD ?? undefined,
      });
      out = { bytes: purchaseDocx(blocks), filled: [], warnings: [] };
    } else if (mode === 'najom') {
      const broker = await currentBroker(supa);
      const { blocks } = leaseBlocks({
        kind: kind as 'byt' | 'dom' | 'stavba', broker, landlords: [seller, ...coSellers], lv, ws, mandate,
        rent: FD ? parseEuro(fd('rent')) : (parseEuro(q.get('najomne')) ?? (m.asking_price == null ? null : Number(m.asking_price))), services: FD ? parseEuro(fd('services')) : parseEuro(q.get('sluzby')), deposit: FD ? parseEuro(fd('deposit')) : parseEuro(q.get('zabezpeka')),
        start: FD ? fd('start') : skDate(q.get('od')), end: FD ? fd('end') : skDate(q.get('do')), signPlace, signDate, fields: FD ?? undefined,
      });
      out = { bytes: purchaseDocx(blocks), filled: [], warnings: [] };
    } else if (mode === 'kupna') {
      const broker = await currentBroker(supa);
      const u = FD ? fd('payment') : q.get('uhrada');
      const payment: PaymentMode = u === 'ucet' || u === 'uver' ? u : 'uschova';
      const pf = FD ? fd('fee') : q.get('poplatok');
      const fee: FeePayer = pf === 'predavajuci' || pf === 'polovica' ? pf : 'kupujuci';
      const { blocks } = purchaseBlocks({
        kind: kind!, broker, sellers: [seller, ...coSellers], lv, ws, mandate,
        price: FD ? parseEuro(fd('price')) : (parseEuro(q.get('cena')) ?? (m.asking_price == null ? null : Number(m.asking_price))), deposit: FD ? parseEuro(fd('deposit')) : parseEuro(q.get('zaloha')), payment, fee, signPlace, signDate, fields: FD ?? undefined,
      });
      out = { bytes: purchaseDocx(blocks), filled: [], warnings: [] };
    } else {
      out = fillHandoverDocx(bytes, { seller, coSellers, lv, kind, mandate, address: [ws.street, ws.number].filter(Boolean).join(' ') || null, signPlace, signDate, fields: FD ?? undefined });
    }
  } catch (e) {
    return back(e instanceof TemplateError ? e.message : 'Dokument sa nepodarilo vyplniť. Dajte vedieť správcovi.');
  }

  const { error } = await supa.rpc('log_document_generated', { p_mandate: id, p_code: code });
  if (error) return back(friendlyError(error.message));
  // Lehota z rezervačnej dohody sa zapíše ako termín náboru pre Kalendár (0049). Chyba nezablokuje stiahnutie dokumentu.
  // Rovnako termín podpisu kúpnej zmluvy (nepovinné pole „Termín podpisu“).
  const dueKind = mode === 'rezervacia' ? 'rezervacia' : mode === 'kupna' ? 'kupna' : null;
  const reservationDue = dueKind ? isoDateOrNull(FD ? (FD.deadline_iso ?? null) : q.get(dueKind === 'kupna' ? 'termin_kupna' : 'termin')) : null;
  if (dueKind && reservationDue) {
    const { error: dlError } = await supa.rpc('set_mandate_deadline', { p_mandate: id, p_kind: dueKind, p_date: reservationDue, p_label: null });
    if (dlError) console.error('deadline save failed:', dlError.message);
  }

  const name = `${extra ? extra : mode === 'rezervacia' ? `Rezervacia-${model}` : mode === 'kupna' ? 'Kupna-zmluva' : mode === 'najom' ? 'Najomna-zmluva' : 'Preberaci-protokol'}-${asciiSlug(m.title)}.docx`;
  return new NextResponse(Buffer.from(out.bytes), {
    headers: {
      'content-type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'content-disposition': `attachment; filename="${name}"`,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}
