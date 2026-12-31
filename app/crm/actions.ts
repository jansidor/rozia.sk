'use server';

import { ALL_CHECK_KEYS, stepByKey } from '@/lib/crm/deal';
import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { START_HIDDEN_COOKIE } from '@/lib/crm/onboarding';
import { revalidatePath } from 'next/cache';
import { crmClient, crmConfigured, requireStaff } from '@/lib/crm/session';
import { CRM_ACCOUNT, CRM_FORGOT, CRM_HOME, CRM_LOGIN, isEmailLinkType, isTokenHash, needsNewPassword, passwordProblem } from '@/lib/crm/guard';
import { friendlyError } from '@/lib/crm/errors';
import { parseHierarchy, parseProfile } from '@/lib/crm/profile';
import { authAdmin, removePrivateFile } from '@/lib/crm/service';
import { MANDATE_FILE_BUCKET, isContractKind } from '@/lib/crm/legal';
import { safeBack } from '@/lib/crm/legal-paths';
import { isRole, ROLE_LABEL } from '@/lib/crm/nav';
import { isPropertyType, isTransaction } from '@/lib/crm/mandate';
import { MANDATE_FIELDS, mandateValues, type MandateFormState } from '@/lib/crm/mandate-form';
import { parseCommissionForm } from '@/lib/crm/commission';
import { parseEntityForm } from '@/lib/crm/invoice';
import { parseAmount } from '@/lib/crm/commission';
import { isSettable } from '@/lib/crm/documents';
import { sendFinanceMail } from '@/lib/crm/finance-mail';
import { cleanIssuePage, issueMessageProblem, notifyIssue } from '@/lib/crm/issue';
import { isDecision, isMethod, isParty, isRisk } from '@/lib/crm/aml';
import { parseDue, parseTime, todayBratislava } from '@/lib/crm/tasks';
import { loadNameMasker } from '@/lib/crm/client-names-load';
import { TASK_NAME_WARNING } from '@/lib/crm/client-names';
import { isCalView, isEventCategory, parseDay } from '@/lib/crm/calendar';
import { FOLLOW_UP_MAX, FOLLOW_UP_TITLE } from '@/lib/crm/visit';
import { parseWishForm } from '@/lib/crm/wishes';
import { parseCaseForm } from '@/lib/crm/case';
import { sendOfferMail, type OfferMailItem } from '@/lib/crm/offer-mail';
import { SELLER_REPORT_MAX, sendSellerReportMail } from '@/lib/crm/seller-report';
import { parseGoalForm, quarterOf } from '@/lib/crm/goals';
import { isDeadlineKind, isoDateOrNull, type DeadlineKind } from '@/lib/crm/deadlines';
import { sendLegalMail } from '@/lib/crm/legal-mail';
import { parseBirthInput } from '@/lib/crm/birthdays';
import { mergeRecord } from '@/lib/crm/edit-merge';
import { CLIENT_EDIT_FIELDS, CLIENT_FIELD_LABEL, mergeClientEdit, type ClientEditValues } from '@/lib/crm/client-merge';
import { parseCoefficient, parseMinDeals } from '@/lib/crm/career';
import { isChannel } from '@/lib/crm/channels';
import { TEST_PUSH, parseSubscription } from '@/lib/crm/push-payload';
import { pushTo } from '@/lib/crm/push';
import { normalizeDriveFolderUrl } from '@/lib/crm/drive';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (data: FormData, key: string) => String(data.get(key) ?? '').trim();
const back = (path: string, params: Record<string, string>) => `${path}${path.includes('?') ? '&' : '?'}${new URLSearchParams(params).toString()}`;

/** Prihlásenie e-mailom a heslom. Pri chybe vždy rovnaká správa (neprezrádza, či účet existuje). */
export async function signIn(data: FormData): Promise<void> {
  const email = text(data, 'email').toLowerCase();
  const password = String(data.get('password') ?? '');
  if (!email || !password || email.length > 254 || password.length > 200) redirect(back(CRM_LOGIN, { chyba: '1' }));
  const supa = await crmClient();
  const { error } = await supa.auth.signInWithPassword({ email, password });
  if (error) redirect(back(CRM_LOGIN, { chyba: '1' }));
  redirect(CRM_HOME);
}

/** Prihlásenie pre formulár s animáciou: vráti stav namiesto presmerovania (presmeruje až klient po rozsvietení ulice). */
export async function signInAnimated(_prev: { ok?: boolean; error?: string }, data: FormData): Promise<{ ok?: boolean; error?: string }> {
  const email = text(data, 'email').toLowerCase();
  const password = String(data.get('password') ?? '');
  const fail = { error: 'Prihlásenie sa nepodarilo. Skontrolujte e-mail a heslo.' };
  if (!email || !password || email.length > 254 || password.length > 200) return fail;
  const supa = await crmClient();
  const { error } = await supa.auth.signInWithPassword({ email, password });
  return error ? fail : { ok: true };
}

export async function signOut(): Promise<void> {
  const supa = await crmClient();
  await supa.auth.signOut();
  redirect(CRM_LOGIN);
}

/** Maklér si vezme nepridelené ocenenie. Limit, pobočku a súbeh strážia databázové pravidlá, nie toto rozhranie. */
export async function claimValuation(data: FormData): Promise<void> {
  const id = text(data, 'id');
  if (!UUID.test(id)) redirect(back('/crm/nepridelene/', { chyba: friendlyError('') }));
  const supa = await crmClient();
  const { error } = await supa.rpc('claim_unassigned', { p_valuation: id });
  if (error) redirect(back('/crm/nepridelene/', { chyba: friendlyError(error.message) }));
  redirect(back('/crm/ocenenia/', { ok: 'Ocenenie je vaše.' }));
}

/** Maklér vráti prevzaté ocenenie (bez náboru) do Nepridelených, aby ho mohol vziať kolega (0053). */
export async function releaseValuation(data: FormData): Promise<void> {
  const id = text(data, 'id');
  if (!UUID.test(id)) redirect(back('/crm/ocenenia/', { chyba: friendlyError('') }));
  const supa = await crmClient();
  const { error } = await supa.rpc('release_valuation', { p_valuation: id });
  if (error) redirect(back(`/crm/ocenenia/${id}/`, { chyba: friendlyError(error.message) }));
  redirect(back('/crm/nepridelene/', { ok: 'Ocenenie je vrátené medzi nepridelené.' }));
}

/** Admin pridelí ocenenie maklérovi. */
export async function assignValuation(data: FormData): Promise<void> {
  const id = text(data, 'id');
  const to = text(data, 'to');
  if (!UUID.test(id) || !UUID.test(to)) redirect(back('/crm/pridelenie/', { chyba: 'Vyberte makléra.' }));
  const supa = await crmClient();
  const { error } = await supa.rpc('assign_valuation', { p_valuation: id, p_to: to, p_note: null });
  if (error) redirect(back('/crm/pridelenie/', { chyba: friendlyError(error.message) }));
  redirect(back('/crm/pridelenie/', { ok: 'Ocenenie je pridelené.' }));
}

const FINANCING = ['nove', 'priprava', 'riesi_sa', 'vyriesene', 'neriesi_sa'] as const;

/** Financie (alebo admin) zmenia stav financovania náboru. Pri „Nerieši sa“ treba dôvod (kontroluje aj databáza). */
export async function setFinancing(data: FormData): Promise<void> {
  const id = text(data, 'id');
  const status = text(data, 'status');
  const reason = text(data, 'reason');
  const page = `/crm/financovanie/${id}/`;
  if (!UUID.test(id) || !(FINANCING as readonly string[]).includes(status)) redirect(back('/crm/financovanie/', { chyba: GENERIC }));
  const supa = await crmClient();
  const { error } = await supa.rpc('set_financing_status', { p_mandate: id, p_status: status, p_reason: reason || null });
  if (error) redirect(back(page, { chyba: friendlyError(error.message) }));
  redirect(back(page, { ok: 'Stav financovania je uložený.' }));
}

/** Maklér (svoj aktívny nábor) alebo admin označí, že klient chce financovanie cez Financie Rozie (set_financing_wanted, 0019). */
export async function setFinancingWanted(data: FormData): Promise<void> {
  const id = text(data, 'id');
  const wanted = text(data, 'wanted');
  if (!UUID.test(id) || (wanted !== '1' && wanted !== '0')) redirect(back('/crm/nabory/', { chyba: GENERIC }));
  const supa = await crmClient();
  const { data: before } = await supa.from('mandates').select('financing_wanted').eq('id', id).maybeSingle();
  const { error } = await supa.rpc('set_financing_wanted', { p_mandate: id, p_wanted: wanted === '1' });
  if (error) redirect(back(mandatePage(id, 'strany'), { chyba: friendlyError(error.message) }));
  // E-mail Financiám len pri skutočnej zmene na „chce“ (opakované kliknutie nič nerobí). Chyba odoslania označenie nezruší.
  let mailed = 0;
  if (wanted === '1' && (before as { financing_wanted?: boolean } | null)?.financing_wanted !== true) {
    const { data: m } = await supa
      .from('mandates')
      .select('title, property_type, address, area_m2, asking_price, branch:branches(name), client:clients(full_name, phone, email), broker:staff(full_name)')
      .eq('id', id)
      .maybeSingle();
    if (m) {
      const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));
      const r = m as unknown as {
        title: string; property_type: string | null; address: string | null; area_m2: number | null; asking_price: number | null;
        branch: { name: string } | { name: string }[] | null;
        client: { full_name: string; phone: string | null; email: string | null } | { full_name: string; phone: string | null; email: string | null }[] | null;
        broker: { full_name: string } | { full_name: string }[] | null;
      };
      const c = one(r.client);
      mailed = await sendFinanceMail({
        mandateId: id, title: r.title, propertyType: r.property_type, address: r.address, areaM2: r.area_m2, askingPrice: r.asking_price,
        branch: one(r.branch)?.name ?? null, brokerName: one(r.broker)?.full_name ?? null, brokerPhone: null,
        clientName: c?.full_name ?? null, clientPhone: c?.phone ?? null, clientEmail: c?.email ?? null,
      });
    }
  }
  redirect(back(mandatePage(id, 'strany'), { ok: wanted === '1' ? (mailed > 0 ? 'Financie uvidia označenie a dostali e-mail.' : 'Financie uvidia, že klient chce financovanie cez nás.') : 'Označenie financovania je zrušené.' }));
}

/** Poznámka k financovaniu (len Financie a admin; RLS to vynucuje aj v databáze). */
export async function addFinancingNote(data: FormData): Promise<void> {
  const id = text(data, 'id');
  const body = text(data, 'body');
  const page = `/crm/financovanie/${id}/`;
  if (!UUID.test(id) || body.length === 0 || body.length > 2000) redirect(back('/crm/financovanie/', { chyba: GENERIC }));
  const supa = await crmClient();
  const { data: auth } = await supa.auth.getUser();
  if (!auth.user) redirect(CRM_LOGIN);
  const { error } = await supa.from('financing_notes').insert({ mandate_id: id, author: auth.user.id, body });
  if (error) redirect(back(page, { chyba: friendlyError(error.message) }));
  redirect(back(page, { ok: 'Poznámka je uložená.' }));
}


const GENERIC = friendlyError('');
const NOT_FOUND = 'Záznam sa nenašiel alebo naň nemáte oprávnenie.';
/** Stránka náboru; `tab` je záložka (komunikacia, dokumentacia, strany…), bez nej Obchodný prípad. */
const UNOWNED_PAGE = '/crm/nabory/bez-majitela/';
const mandatePage = (id: string, tab?: string) => `/crm/nabory/${id}/${tab ? `?zalozka=${tab}` : ''}`;
const valuationPage = (id: string) => `/crm/ocenenia/${id}/`;

/** Z prideleného ocenenia vznikne nábor s predvyplnenými údajmi (funkcia v databáze). */
export async function createMandate(data: FormData): Promise<void> {
  const id = text(data, 'id');
  if (!UUID.test(id)) redirect(back('/crm/ocenenia/', { chyba: GENERIC }));
  const supa = await crmClient();
  const { data: mandateId, error } = await supa.rpc('create_mandate_from_valuation', { p_valuation: id });
  if (error || typeof mandateId !== 'string') redirect(back(valuationPage(id), { chyba: friendlyError(error?.message) }));
  redirect(back(mandatePage(mandateId), { ok: 'Nábor je vytvorený. Doplňte údaje.' }));
}

/** Zmena typu nehnuteľnosti alebo transakcie v nábore (zmenia sa aj navrhnuté dokumenty). */
export async function setMandateType(data: FormData): Promise<void> {
  const id = text(data, 'id');
  if (!UUID.test(id)) redirect(back('/crm/nabory/', { chyba: GENERIC }));
  const ptype = text(data, 'property_type');
  const transaction = text(data, 'transaction');
  if (!isPropertyType(ptype)) redirect(back(mandatePage(id, 'dokumentacia'), { chyba: 'Vyberte typ nehnuteľnosti' }));
  if (!isTransaction(transaction)) redirect(back(mandatePage(id, 'dokumentacia'), { chyba: 'Vyberte predaj alebo prenájom' }));
  const supa = await crmClient();
  const { error } = await supa.rpc('set_mandate_type', { p_mandate: id, p_property_type: ptype, p_transaction: transaction });
  if (error) redirect(back(mandatePage(id, 'dokumentacia'), { chyba: friendlyError(error.message) }));
  redirect(back(mandatePage(id, 'dokumentacia'), { ok: 'Typ je zmenený, dokumenty sú navrhnuté nanovo.' }));
}

const numberOrNull = (raw: string, min: number, max: number): number | null | 'bad' => {
  if (raw === '') return null;
  const n = Number(raw.replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) && n >= min && n <= max ? n : 'bad';
};

/** Úprava údajov náboru (len vlastný aktívny nábor; RLS a zámok 0017). Pri chybe vráti zadané hodnoty, formulár ich nestratí. */
export async function updateMandate(prev: MandateFormState, data: FormData): Promise<MandateFormState> {
  const id = text(data, 'id');
  if (!UUID.test(id)) redirect(back('/crm/nabory/', { chyba: GENERIC }));
  const values = mandateValues(data);
  const fail = (error: string): MandateFormState => ({ error, ok: null, values, seq: prev.seq + 1 });
  const title = text(data, 'title');
  const area = numberOrNull(text(data, 'area_m2'), 0.01, 999_999);
  const price = numberOrNull(text(data, 'asking_price'), 0, 999_999_999);
  const commission = numberOrNull(text(data, 'commission_pct'), 0, 100);
  if (!title || title.length > 200 || area === 'bad' || price === 'bad' || commission === 'bad') {
    return fail('Skontrolujte údaje: názov je povinný, čísla musia byť platné.');
  }
  const supa = await crmClient();
  let write = { title, address: text(data, 'address').slice(0, 300) || null, parcel_no: text(data, 'parcel_no').slice(0, 60) || null, lv_no: text(data, 'lv_no').slice(0, 60) || null, area_m2: area, asking_price: price, commission_pct: commission };
  // Úprava z dvoch okien naraz: polia, ktoré maklér nezmenil, sa vezmú z aktuálneho záznamu, aby sa zmena z druhého okna ticho nestratila.
  if (data.has('orig_title')) {
    const canon = (k: string, raw: string): string => (k === 'area_m2' || k === 'asking_price' || k === 'commission_pct' ? String(numberOrNull(raw.trim(), -1e12, 1e12) ?? '') : raw.trim());
    const pick = (get: (k: string) => string) => Object.fromEntries(MANDATE_FIELDS.map((k) => [k, canon(k, get(k))]));
    const { data: cur } = await supa.from('mandates').select('title, address, parcel_no, lv_no, area_m2, asking_price, commission_pct').eq('id', id).maybeSingle();
    if (cur) {
      const c = cur as Record<string, string | number | null>;
      const merged = mergeRecord(pick((k) => text(data, `orig_${k}`)), pick((k) => (c[k] == null ? '' : String(c[k]))), pick((k) => text(data, k)));
      if (merged.conflicts.length > 0) return fail('Nábor medzitým zmenil niekto iný. Neuložené, načítajte stránku znova, skontrolujte údaje a uložte.');
      const mv = merged.values as Record<string, string>;
      const n = (k: string) => { const r = numberOrNull(mv[k] ?? '', -1e12, 1e12); return r === 'bad' ? null : r; };
      write = { title: (mv.title ?? '') || title, address: (mv.address ?? '').slice(0, 300) || null, parcel_no: (mv.parcel_no ?? '').slice(0, 60) || null, lv_no: (mv.lv_no ?? '').slice(0, 60) || null, area_m2: n('area_m2'), asking_price: n('asking_price'), commission_pct: n('commission_pct') };
    }
  }
  const { data: rows, error } = await supa
    .from('mandates')
    .update({ ...write, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('id');
  if (error || !rows || rows.length === 0) return fail(error ? friendlyError(error.message) : NOT_FOUND);
  // Bez presmerovania: stránka sa načíta nanovo s uloženými údajmi a formulár ukáže potvrdenie.
  revalidatePath(mandatePage(id));
  return { error: null, ok: 'Údaje sú uložené.', values: null, seq: prev.seq + 1 };
}

export async function addMandateNote(data: FormData): Promise<void> {
  const id = text(data, 'id');
  const body = text(data, 'body');
  if (!UUID.test(id) || body.length === 0 || body.length > 2000) redirect(back('/crm/nabory/', { chyba: GENERIC }));
  const supa = await crmClient();
  const { data: auth } = await supa.auth.getUser();
  if (!auth.user) redirect(CRM_LOGIN);
  const { error } = await supa.from('mandate_notes').insert({ mandate_id: id, author: auth.user.id, body });
  if (error) redirect(back(mandatePage(id, 'komunikacia'), { chyba: friendlyError(error.message) }));
  redirect(back(mandatePage(id, 'komunikacia'), { ok: 'Poznámka je uložená.' }));
}

/** Nedohodli sme sa: nábor ide do archívu (kontakt a popis ostanú, rozpracované dokumenty sa zmažú). Dôvod je povinný. */
export async function closeMandate(data: FormData): Promise<void> {
  const id = text(data, 'id');
  const reason = text(data, 'reason');
  if (!UUID.test(id)) redirect(back('/crm/nabory/', { chyba: GENERIC }));
  if (!reason || reason.length > 300) redirect(back(mandatePage(id), { chyba: 'Uveďte dôvod, prečo sa nedohodli.' }));
  const supa = await crmClient();
  const { error } = await supa.rpc('close_mandate_unagreed', { p_mandate: id, p_reason: reason });
  if (error) redirect(back(mandatePage(id), { chyba: friendlyError(error.message) }));
  redirect(back(mandatePage(id), { ok: 'Nábor je v archíve. Môžete ho kedykoľvek obnoviť.' }));
}

export async function restoreMandate(data: FormData): Promise<void> {
  const id = text(data, 'id');
  if (!UUID.test(id)) redirect(back('/crm/nabory/', { chyba: GENERIC }));
  const supa = await crmClient();
  const { error } = await supa.rpc('restore_mandate', { p_mandate: id });
  if (error) redirect(back(mandatePage(id), { chyba: friendlyError(error.message) }));
  redirect(back(mandatePage(id), { ok: 'Nábor je obnovený.' }));
}

/** Odovzdanie náboru kolegovi (klient, poznámky a dokumenty idú s ním). */
export async function handoffMandate(data: FormData): Promise<void> {
  const id = text(data, 'id');
  const to = text(data, 'to');
  const note = text(data, 'note').slice(0, 300);
  if (!UUID.test(id)) redirect(back('/crm/nabory/', { chyba: GENERIC }));
  if (!UUID.test(to)) redirect(back(mandatePage(id), { chyba: 'Vyberte kolegu.' }));
  const supa = await crmClient();
  const { error } = await supa.rpc('handoff_mandate', { p_mandate: id, p_to: to, p_note: note || null });
  if (error) redirect(back(mandatePage(id), { chyba: friendlyError(error.message) }));
  redirect(back('/crm/nabory/', { ok: 'Nábor je odovzdaný kolegovi.' }));
}

/** Vrátený klient: prepojí ocenenie s existujúcim klientom a voliteľne obnoví jeho pôvodný nábor so zmenenými údajmi. */
export async function linkReturningClient(data: FormData): Promise<void> {
  const valuation = text(data, 'valuation');
  const client = text(data, 'client');
  const mandate = text(data, 'mandate');
  if (!UUID.test(valuation) || !UUID.test(client) || (mandate && !UUID.test(mandate))) redirect(back('/crm/ocenenia/', { chyba: GENERIC }));
  const supa = await crmClient();
  const { error } = await supa.rpc('link_returning_client', { p_valuation: valuation, p_client: client, p_restore_mandate: mandate || null });
  if (error) redirect(back(valuationPage(valuation), { chyba: friendlyError(error.message) }));
  if (mandate) redirect(back(mandatePage(mandate), { ok: 'Pôvodný nábor je obnovený. Skontrolujte zmenené údaje.' }));
  redirect(back(valuationPage(valuation), { ok: 'Ocenenie je prepojené s existujúcim klientom.' }));
}

// ───────── Môj účet: dostupnosť a heslo ─────────

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Bratislava' }).format(new Date());

/** Maklér si sám nastaví „Dostupný“ alebo „Neprítomný do dátumu“. Pri neprítomnosti nedostáva nové ocenenia striedaním. */
export async function setMyAvailability(data: FormData): Promise<void> {
  const availability = text(data, 'availability');
  const until = text(data, 'away_until');
  if (availability !== 'available' && availability !== 'away') redirect(back(CRM_ACCOUNT, { chyba: GENERIC }));
  if (availability === 'away' && (!DATE.test(until) || until < today())) {
    redirect(back(CRM_ACCOUNT, { chyba: 'Zadajte dátum návratu (dnes alebo neskôr).' }));
  }
  const supa = await crmClient();
  const { error } = await supa.rpc('set_my_availability', { p_availability: availability, p_away_until: availability === 'away' ? until : null });
  if (error) redirect(back(CRM_ACCOUNT, { chyba: friendlyError(error.message) }));
  redirect(back(CRM_ACCOUNT, { ok: availability === 'away' ? 'Ste vedený ako neprítomný.' : 'Ste vedený ako dostupný.' }));
}

/** Nové heslo prihláseného používateľa (aj po pozvánke alebo odkaze na obnovu hesla). */
export async function setPassword(data: FormData): Promise<void> {
  const password = String(data.get('password') ?? '');
  const problem = passwordProblem(password, String(data.get('confirm') ?? ''));
  if (problem) redirect(back(CRM_ACCOUNT, { chyba: problem, heslo: '1' }));
  const supa = await crmClient();
  const { error } = await supa.auth.updateUser({ password });
  if (error) redirect(back(CRM_ACCOUNT, { chyba: 'Heslo sa nepodarilo uložiť. Skúste iné heslo.', heslo: '1' }));
  redirect(back(CRM_ACCOUNT, { ok: 'Heslo je uložené.' }));
}

/** Žiadosť o odkaz na nové heslo. Odpoveď je vždy rovnaká (neprezrádza, či účet existuje). */
export async function requestPasswordReset(data: FormData): Promise<void> {
  const email = text(data, 'email').toLowerCase();
  if (crmConfigured && email && email.length <= 254 && email.includes('@')) {
    const supa = await crmClient();
    await supa.auth.resetPasswordForEmail(email);
  }
  redirect(back(CRM_FORGOT, { odoslane: '1' }));
}

/** Potvrdenie odkazu z e-mailu (pozvánka, obnova hesla): overí jednorazový kód, nastaví reláciu a pošle nastaviť heslo. */
export async function confirmEmailLink(data: FormData): Promise<void> {
  const tokenHash = text(data, 'token_hash');
  const type = text(data, 'type');
  if (!crmConfigured || !isEmailLinkType(type) || !isTokenHash(tokenHash)) redirect(back(CRM_LOGIN, { odkaz: 'neplatny' }));
  const supa = await crmClient();
  const { error } = await supa.auth.verifyOtp({ type, token_hash: tokenHash });
  if (error) redirect(back(CRM_LOGIN, { odkaz: 'neplatny' }));
  redirect(needsNewPassword(type) ? back(CRM_ACCOUNT, { heslo: '1' }) : CRM_HOME);
}

// ───────── Admin: nastavenia a tím ─────────

export async function setAssignmentMode(data: FormData): Promise<void> {
  const mode = text(data, 'mode');
  const page = '/crm/nastavenia/';
  if (mode !== 'manual' && mode !== 'round_robin') redirect(back(page, { chyba: GENERIC }));
  const supa = await crmClient();
  const { error } = await supa.rpc('set_assignment_mode', { p_mode: mode });
  if (error) redirect(back(page, { chyba: friendlyError(error.message) }));
  redirect(back(page, { ok: mode === 'round_robin' ? 'Nové ocenenia sa prideľujú striedavo v pobočke.' : 'Nové ocenenia prideľujú admini ručne.' }));
}

const TEAM = '/crm/tim/';
/** Po úprave sa vraciame na kartu používateľa, z ktorej formulár prišiel (len /crm/tim/<id>/), inak na zoznam. */
const teamPath = (data: FormData): string => {
  const b = text(data, 'back');
  return /^\/crm\/tim\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/$/i.test(b) ? b : TEAM;
};
const AVAILABILITY = ['available', 'away', 'inactive'] as const;

/** Admin zmení rolu, pobočku, dostupnosť alebo aktívnosť zamestnanca (funkcia v databáze, so záznamom v audite). */
export async function updateStaff(data: FormData): Promise<void> {
  const id = text(data, 'id');
  const role = text(data, 'role');
  const branch = text(data, 'branch');
  const availability = text(data, 'availability');
  const until = text(data, 'away_until');
  const active = text(data, 'active') === '1';
  if (!UUID.test(id) || !isRole(role) || (branch && !UUID.test(branch)) || !(AVAILABILITY as readonly string[]).includes(availability)) {
    redirect(back(teamPath(data), { chyba: GENERIC }));
  }
  if (availability === 'away' && !DATE.test(until)) redirect(back(teamPath(data), { chyba: 'Pri neprítomnosti zadajte dátum návratu.' }));
  const supa = await crmClient();
  const { error } = await supa.rpc('admin_set_staff', {
    p_staff: id, p_role: role, p_branch: branch || null, p_active: active, p_availability: availability,
    p_away_until: availability === 'away' ? until : null,
  });
  if (error) redirect(back(teamPath(data), { chyba: friendlyError(error.message) }));
  redirect(back(teamPath(data), { ok: 'Zmeny sú uložené.' }));
}

/** Karta používateľa: každý si vyplní svoje osobné a fakturačné údaje (hierarchiu a percento nemení). */
export async function saveMyProfile(data: FormData): Promise<void> {
  await requireStaff();
  const p = parseProfile(data);
  if (!p.ok) redirect(back(CRM_ACCOUNT, { chyba: p.error }));
  const v = p.value;
  const supa = await crmClient();
  const { error } = await supa.rpc('set_my_profile', {
    p_full_name: v.full_name, p_phone: v.phone, p_birth: v.birth || null, p_billing_name: v.billing_name, p_ico: v.ico, p_dic: v.dic,
    p_ic_dph: v.ic_dph, p_address: v.address, p_zip: v.zip, p_city: v.city, p_past: v.past,
  });
  if (error) redirect(back(CRM_ACCOUNT, { chyba: friendlyError(error.message) }));
  redirect(back(CRM_ACCOUNT, { ok: 'Údaje sú uložené.' }));
}

/** Zmazanie fotky používateľa (svojej, admin ktorejkoľvek). Súbor sa zmaže v dennej údržbe. */
export async function removeStaffPhoto(data: FormData): Promise<void> {
  const { me } = await requireStaff();
  const id = text(data, 'id');
  if (!UUID.test(id)) redirect(back(CRM_HOME, { chyba: GENERIC }));
  const target = id === me.id && text(data, 'back') === '' ? CRM_ACCOUNT : teamPath(data);
  const supa = await crmClient();
  const { error } = await supa.rpc('set_staff_photo', { p_staff: id, p_path: null });
  if (error) redirect(back(target, { chyba: friendlyError(error.message) }));
  redirect(back(target, { ok: 'Fotka je zmazaná.' }));
}

/** „Odstrániť“ používateľa = vypnúť účet (história, nábory a provízie ostanú). Sám seba ani posledného admina vypnúť nemožno (stráži databáza). */
export async function deactivateStaff(data: FormData): Promise<void> {
  await requireStaff('admin');
  const id = text(data, 'id');
  if (!UUID.test(id)) redirect(back(TEAM, { chyba: GENERIC }));
  const supa = await crmClient();
  const { data: s } = await supa.from('staff').select('role, branch_id, availability, away_until').eq('id', id).maybeSingle();
  if (!s) redirect(back(TEAM, { chyba: GENERIC }));
  const { error } = await supa.rpc('admin_set_staff', {
    p_staff: id, p_role: s.role, p_branch: s.branch_id, p_active: false, p_availability: s.availability,
    p_away_until: s.availability === 'away' ? s.away_until : null,
  });
  if (error) redirect(back(TEAM, { chyba: friendlyError(error.message) }));
  redirect(back(TEAM, { ok: 'Účet je vypnutý. Používateľ sa už neprihlási, jeho história a provízie ostali.' }));
}

/** Admin zapne alebo vypne pobočku v Nastaveniach. Vypnutá pobočka sa neponúka pri novom používateľovi; vypnúť ju nejde, kým má aktívnych ľudí alebo je záložnou pobočkou. */
export async function setBranchActive(data: FormData): Promise<void> {
  await requireStaff('admin');
  const id = text(data, 'id');
  const active = text(data, 'active') === '1';
  const SETTINGS = text(data, 'from') === 'pobocky' ? '/crm/pobocky/' : '/crm/nastavenia/';
  if (!UUID.test(id)) redirect(back(SETTINGS, { chyba: GENERIC }));
  const supa = await crmClient();
  if (!active) {
    const [{ count: people }, { count: fallbackFor }] = await Promise.all([
      supa.from('staff').select('id', { count: 'exact', head: true }).eq('branch_id', id).eq('active', true),
      supa.from('branches').select('id', { count: 'exact', head: true }).eq('fallback_branch_id', id).eq('active', true),
    ]);
    if ((people ?? 0) > 0) redirect(back(SETTINGS, { chyba: 'Pobočku nejde vypnúť, kým v nej pracujú aktívni ľudia. Najprv ich presuňte v Používateľoch.' }));
    if ((fallbackFor ?? 0) > 0) redirect(back(SETTINGS, { chyba: 'Pobočku nejde vypnúť, je záložnou pobočkou pre inú pobočku.' }));
  }
  const { data: row, error } = await supa.from('branches').update({ active }).eq('id', id).select('id').maybeSingle();
  if (error || !row) redirect(back(SETTINGS, { chyba: error ? friendlyError(error.message) : NOT_FOUND }));
  redirect(back(SETTINGS, { ok: active ? 'Pobočka je zapnutá.' : 'Pobočka je vypnutá.' }));
}

/** Admin pridá alebo upraví pobočku (save_branch, 0079, so záznamom v audite). Pobočky sa nemažú, len vypínajú (setBranchActive). */
export async function saveBranch(data: FormData): Promise<void> {
  await requireStaff('admin');
  const id = text(data, 'id');
  const BRANCHES = '/crm/pobocky/';
  if (id && !UUID.test(id)) redirect(back(BRANCHES, { chyba: GENERIC }));
  const supa = await crmClient();
  const { error } = await supa.rpc('save_branch', {
    p_id: id || null, p_name: text(data, 'name'), p_city: text(data, 'city'), p_street: text(data, 'street'),
    p_zip: text(data, 'zip'), p_phone: text(data, 'phone'), p_email: text(data, 'email'),
  });
  if (error) redirect(back(BRANCHES, { chyba: friendlyError(error.message) }));
  redirect(back(BRANCHES, { ok: id ? 'Pobočka je uložená.' : 'Pobočka je pridaná.' }));
}

/** Admin pridá alebo zmení kariérnu úroveň (save_career_level, 0065). Nemení žiadnu províziu. */
export async function saveCareerLevel(data: FormData): Promise<void> {
  await requireStaff('admin');
  const SETTINGS = '/crm/nastavenia/';
  const id = text(data, 'id');
  const min = parseMinDeals(text(data, 'min'));
  if (id && !UUID.test(id)) redirect(back(SETTINGS, { chyba: GENERIC }));
  if (min === undefined) redirect(back(SETTINGS, { chyba: 'Hranicu zadajte ako celé číslo od 0 do 100 000.' }));
  const coef = parseCoefficient(text(data, 'coef'));
  if (coef === undefined) redirect(back(SETTINGS, { chyba: 'Koeficient zadajte ako číslo väčšie ako 0 a najviac 1, napríklad 0.45.' }));
  const supa = await crmClient();
  const { error } = await supa.rpc('save_career_level', { p_id: id || null, p_name: text(data, 'name'), p_min: min, p_coef: coef });
  if (error) redirect(back(SETTINGS, { chyba: friendlyError(error.message) }));
  redirect(back(SETTINGS, { ok: 'Kariérna úroveň je uložená.' }));
}

/** Admin zmaže kariérnu úroveň (delete_career_level, 0065). */
export async function deleteCareerLevel(data: FormData): Promise<void> {
  await requireStaff('admin');
  const SETTINGS = '/crm/nastavenia/';
  const id = text(data, 'id');
  if (!UUID.test(id)) redirect(back(SETTINGS, { chyba: GENERIC }));
  const supa = await crmClient();
  const { error } = await supa.rpc('delete_career_level', { p_id: id });
  if (error) redirect(back(SETTINGS, { chyba: friendlyError(error.message) }));
  redirect(back(SETTINGS, { ok: 'Kariérna úroveň je zmazaná.' }));
}

/** Pošle správu do kanála pri obchodnom prípade (post_mandate_message, 0066). Druhá strana dostane upozornenie. */
export async function postMandateMessage(data: FormData): Promise<void> {
  const id = text(data, 'id');
  const channel = text(data, 'channel');
  const back_ = safeBack(text(data, 'back'), '/crm/');
  if (!UUID.test(id) || !isChannel(channel)) redirect(back(back_, { chyba: GENERIC }));
  const supa = await crmClient();
  const { error } = await supa.rpc('post_mandate_message', { p_mandate: id, p_channel: channel, p_body: text(data, 'body') });
  if (error) redirect(`${back(back_, { chyba: friendlyError(error.message) })}#kanal-${channel}`);
  revalidatePath(back_);
  redirect(`${back(back_, { ok: 'Správa je odoslaná.' })}#kanal-${channel}`);
}

/** Admin určí, či je maklér manažér (vidí všetky transakcie). */
export async function setStaffManager(data: FormData): Promise<void> {
  await requireStaff('admin');
  const id = text(data, 'id');
  if (!UUID.test(id)) redirect(back(teamPath(data), { chyba: GENERIC }));
  const supa = await crmClient();
  const { error } = await supa.rpc('admin_set_staff_manager', { p_staff: id, p_manager: text(data, 'manager') === '1' });
  if (error) redirect(back(teamPath(data), { chyba: friendlyError(error.message) }));
  redirect(back(teamPath(data), { ok: 'Zmena je uložená.' }));
}

/** Admin doplní kartu používateľa vrátane pozície v hierarchii, nadriadeného a percenta. */
export async function saveStaffProfile(data: FormData): Promise<void> {
  await requireStaff('admin');
  const id = text(data, 'id');
  if (!UUID.test(id)) redirect(back(teamPath(data), { chyba: GENERIC }));
  const p = parseProfile(data);
  const h = parseHierarchy(data);
  if (!p.ok) redirect(back(teamPath(data), { chyba: p.error }));
  if (!h.ok) redirect(back(teamPath(data), { chyba: h.error }));
  const v = p.value;
  const supa = await crmClient();
  const { error } = await supa.rpc('admin_set_staff_profile', {
    p_staff: id, p_full_name: v.full_name, p_phone: v.phone, p_birth: v.birth || null, p_billing_name: v.billing_name, p_ico: v.ico,
    p_dic: v.dic, p_ic_dph: v.ic_dph, p_address: v.address, p_zip: v.zip, p_city: v.city, p_past: v.past,
    p_position: h.value.position, p_supervisor: h.value.supervisor, p_pct: h.value.pct,
  });
  if (error) redirect(back(teamPath(data), { chyba: friendlyError(error.message) }));
  redirect(back(teamPath(data), { ok: 'Karta používateľa je uložená.' }));
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Pozvánka nového zamestnanca: Supabase pošle e-mail s odkazom, cez ktorý si nastaví heslo.
 * Rolu admina overí server pred použitím servisného kľúča; zápis do staff ide v mene admina (funkcia s auditom).
 * Ak zápis zlyhá, pozvaný účet sa zmaže, aby neostal účet bez roly.
 */
export async function inviteStaff(data: FormData): Promise<void> {
  await requireStaff('admin');
  const email = text(data, 'email').toLowerCase();
  const fullName = text(data, 'full_name');
  const role = text(data, 'role');
  const branch = text(data, 'branch');
  if (!EMAIL.test(email) || email.length > 254 || !fullName || fullName.length > 120 || !isRole(role) || (branch && !UUID.test(branch))) {
    redirect(back(TEAM, { chyba: 'Skontrolujte meno, e-mail a rolu.' }));
  }
  if (role === 'broker' && !branch) redirect(back(TEAM, { chyba: 'Maklér musí mať pobočku.' }));
  const admin = authAdmin();
  if (!admin) redirect(back(TEAM, { chyba: 'Pozvánky nie sú nastavené (chýba serverový kľúč Supabase).' }));
  const { data: invited, error: inviteError } = await admin.inviteUserByEmail(email, { data: { full_name: fullName } });
  if (inviteError || !invited.user) {
    const exists = /already|registered|exists/i.test(inviteError?.message ?? '');
    redirect(back(TEAM, { chyba: exists ? 'Účet s týmto e-mailom už existuje.' : 'Pozvánku sa nepodarilo odoslať.' }));
  }
  const supa = await crmClient();
  const { error } = await supa.rpc('admin_add_staff', { p_user: invited.user.id, p_full_name: fullName, p_email: email, p_role: role, p_branch: branch || null });
  if (error) {
    await admin.deleteUser(invited.user.id);
    redirect(back(TEAM, { chyba: friendlyError(error.message) }));
  }
  redirect(back(TEAM, { ok: 'Pozvánka je odoslaná. Nový kolega si cez odkaz v e-maile nastaví heslo.' }));
}

/** 7 krokov obchodu: posun na krok (Predchádzajúci / Ďalší krok). Oprávnenie a pravidlá stráži set_deal_step (0014). */
export async function setDealStep(data: FormData): Promise<void> {
  const id = text(data, 'id');
  const step = Number(text(data, 'step'));
  if (!UUID.test(id) || !Number.isInteger(step) || step < 1 || step > 7) redirect(back('/crm/nabory/', { chyba: GENERIC }));
  const supa = await crmClient();
  const { error } = await supa.rpc('set_deal_step', { p_mandate: id, p_step: step });
  if (error) redirect(back(mandatePage(id), { chyba: friendlyError(error.message) }));
  redirect(`${mandatePage(id)}?${new URLSearchParams({ ok: `Obchod je v kroku ${step}.` }).toString()}#obchod`);
}

/** Odškrtnutie dokladu v kroku obchodu. Krok k položke sa berie z definície v lib/crm/deal.ts, nie z formulára. */
export async function toggleDealCheck(data: FormData): Promise<void> {
  const id = text(data, 'id');
  const item = text(data, 'item');
  const step = stepByKey(item);
  const view = text(data, 'view');
  if (!UUID.test(id) || !step) redirect(back('/crm/nabory/', { chyba: GENERIC }));
  const supa = await crmClient();
  const { error } = await supa.rpc('set_deal_check', { p_mandate: id, p_step: step.n, p_item: item, p_done: text(data, 'done') === '1' });
  if (error) redirect(back(mandatePage(id), { chyba: friendlyError(error.message) }));
  redirect(`${mandatePage(id)}${/^[1-7]$/.test(view) ? `?krok=${view}` : ''}#obchod`);
}

/**
 * Odškrtnutie dokladu bez načítania stránky: volá ho klientský komponent DealCheck, ktorý zmenu ukáže hneď.
 * Vracia výsledok namiesto presmerovania; pri chybe komponent vráti pôvodný stav a ukáže hlášku. Nastavuje sa požadovaný stav (nie prepnutie), preto poradie rýchlych klikov nevadí.
 */
export async function setDealCheck(id: string, item: string, done: boolean): Promise<{ ok: boolean; error?: string }> {
  const step = stepByKey(item);
  if (!UUID.test(id) || !step) return { ok: false, error: GENERIC };
  const supa = await crmClient();
  const { error } = await supa.rpc('set_deal_check', { p_mandate: id, p_step: step.n, p_item: item, p_done: done === true });
  if (error) return { ok: false, error: friendlyError(error.message) };
  revalidatePath(mandatePage(id));
  return { ok: true };
}

/** Potvrdenie uzavretého obchodu v 7. kroku: nábor prejde do stavu Predaný s dátumom uzavretia (close_deal, 0016). */
export async function closeDeal(data: FormData): Promise<void> {
  const id = text(data, 'id');
  if (!UUID.test(id)) redirect(back('/crm/nabory/', { chyba: GENERIC }));
  const supa = await crmClient();
  const { error } = await supa.rpc('close_deal', { p_mandate: id, p_items: [...ALL_CHECK_KEYS] });
  if (error) redirect(`${mandatePage(id)}?${new URLSearchParams({ chyba: friendlyError(error.message) }).toString()}#obchod`);
  redirect(`${mandatePage(id)}?${new URLSearchParams({ ok: 'Obchod je uzavretý a označený zelenou fajkou v zozname.' }).toString()}#obchod`);
}

/** Odkaz pre klienta na stav obchodu (create_deal_share, 0052). Kód sa ukazuje len v detaile náboru. */
export async function createDealShare(data: FormData): Promise<void> {
  const id = text(data, 'id');
  if (!UUID.test(id)) redirect(back('/crm/nabory/', { chyba: GENERIC }));
  const supa = await crmClient();
  const { error } = await supa.rpc('create_deal_share', { p_mandate: id });
  if (error) redirect(`${mandatePage(id)}?${new URLSearchParams({ chyba: friendlyError(error.message) }).toString()}#odkaz-klient`);
  redirect(`${mandatePage(id)}?${new URLSearchParams({ ok: 'Odkaz pre klienta je vytvorený.' }).toString()}#odkaz-klient`);
}

export async function revokeDealShare(data: FormData): Promise<void> {
  const id = text(data, 'id');
  if (!UUID.test(id)) redirect(back('/crm/nabory/', { chyba: GENERIC }));
  const supa = await crmClient();
  const { error } = await supa.rpc('revoke_deal_share', { p_mandate: id });
  if (error) redirect(`${mandatePage(id)}?${new URLSearchParams({ chyba: friendlyError(error.message) }).toString()}#odkaz-klient`);
  redirect(`${mandatePage(id)}?${new URLSearchParams({ ok: 'Odkaz pre klienta je zrušený, prestal fungovať.' }).toString()}#odkaz-klient`);
}

/** Omylom uzavretý obchod vráti do aktívnych len admin (reopen_deal, 0016). */
export async function reopenDeal(data: FormData): Promise<void> {
  const id = text(data, 'id');
  if (!UUID.test(id)) redirect(back('/crm/nabory/', { chyba: GENERIC }));
  const supa = await crmClient();
  const { error } = await supa.rpc('reopen_deal', { p_mandate: id });
  if (error) redirect(`${mandatePage(id)}?${new URLSearchParams({ chyba: friendlyError(error.message) }).toString()}#obchod`);
  redirect(`${mandatePage(id)}?${new URLSearchParams({ ok: 'Obchod je znova otvorený v 7. kroku.' }).toString()}#obchod`);
}

const COMMISSIONS = '/crm/provizie/';

/** Admin zapíše alebo opraví províziu uzavretého obchodu. Podiel makléra (percento makléra, kariérna úroveň) vypočíta databáza (record_commission). */
export async function recordCommission(data: FormData): Promise<void> {
  const id = text(data, 'id');
  if (!UUID.test(id)) redirect(back(COMMISSIONS, { chyba: GENERIC }));
  // Z karty Obchodný prípad (from=nabor) sa vraciame na nehnuteľnosť, z Provízií na Provízie.
  const fromCase = text(data, 'from') === 'nabor';
  const form = parseCommissionForm(text(data, 'sale_price'), text(data, 'gross'), text(data, 'note'));
  if (!form.ok) redirect(fromCase ? back(mandatePage(id), { chyba: form.error }) : `${COMMISSIONS}?${new URLSearchParams({ chyba: form.error, upravit: id }).toString()}#p-${id}`);
  const supa = await crmClient();
  const { data: share, error } = await supa.rpc('record_commission', { p_mandate: id, p_sale_price: form.salePrice, p_gross: form.gross, p_note: form.note });
  if (error) redirect(fromCase ? back(mandatePage(id), { chyba: friendlyError(error.message) }) : `${COMMISSIONS}?${new URLSearchParams({ chyba: friendlyError(error.message), upravit: id }).toString()}#p-${id}`);
  revalidatePath(COMMISSIONS);
  revalidatePath(mandatePage(id));
  const pct = Math.round(Number(share) * 100);
  const ok = `Provízia je zaúčtovaná, podiel makléra ${pct} %.`;
  redirect(fromCase ? back(mandatePage(id), { ok }) : `${COMMISSIONS}?${new URLSearchParams({ ok }).toString()}#p-${id}`);
}

/** Admin označí províziu ako vyplatenú alebo omyl vráti (set_commission_paid, 0018). */
export async function setCommissionPaid(data: FormData): Promise<void> {
  const id = text(data, 'id');
  if (!UUID.test(id)) redirect(back(COMMISSIONS, { chyba: GENERIC }));
  const paid = text(data, 'paid') === '1';
  const supa = await crmClient();
  const { error } = await supa.rpc('set_commission_paid', { p_mandate: id, p_paid: paid });
  if (error) redirect(back(COMMISSIONS, { chyba: friendlyError(error.message) }));
  revalidatePath(COMMISSIONS);
  redirect(`${COMMISSIONS}?${new URLSearchParams({ ok: paid ? 'Provízia je označená ako vyplatená.' : 'Provízia je vrátená medzi nevyplatené.' }).toString()}#p-${id}`);
}

const INVOICES = '/crm/faktury/';

/** Admin uloží vystavovateľa faktúr (s platnosťou od-do). Kontrolu robí save_billing_entity (0022). IBAN, DIČ a pod. sa zadávajú tu, nie v kóde. */
export async function saveBillingEntity(data: FormData): Promise<void> {
  const form = parseEntityForm((k) => String(data.get(k) ?? ''));
  if (!form.ok) redirect(`${INVOICES}?${new URLSearchParams({ chyba: form.error }).toString()}#vystavovatel`);
  const v = form.value;
  if (v.id && !UUID.test(v.id)) redirect(back(INVOICES, { chyba: GENERIC }));
  const supa = await crmClient();
  const { error } = await supa.rpc('save_billing_entity', {
    p_id: v.id, p_name: v.name, p_trade_name: v.tradeName, p_legal_form: v.legalForm, p_valid_from: v.validFrom, p_valid_to: v.validTo,
    p_ico: v.ico, p_dic: v.dic, p_ic_dph: v.icDph, p_vat_payer_from: v.vatPayerFrom, p_street: v.street, p_city: v.city, p_zip: v.zip,
    p_iban: v.iban, p_bic: v.bic, p_bank_name: v.bankName, p_email: v.email, p_payouts_issuer: v.payoutsIssuer,
  });
  if (error) redirect(`${INVOICES}?${new URLSearchParams({ chyba: friendlyError(error.message) }).toString()}#vystavovatel`);
  revalidatePath(INVOICES);
  redirect(`${INVOICES}?${new URLSearchParams({ ok: 'Vystavovateľ je uložený.' }).toString()}#vystavovatel`);
}

/** Admin vystaví faktúru za províziu uzavretého obchodu od vybraného vystavovateľa (platí ich viac naraz, 0041). Číslo, sumy a DPH určí databáza (issue_invoice). */
export async function issueInvoice(data: FormData): Promise<void> {
  const id = text(data, 'id');
  if (!UUID.test(id)) redirect(back(INVOICES, { chyba: GENERIC }));
  const description = text(data, 'description') || null;
  const entity = text(data, 'entity') || null;
  if (entity && !UUID.test(entity)) redirect(back(INVOICES, { chyba: GENERIC }));
  const supa = await crmClient();
  const { data: invoice, error } = await supa.rpc('issue_invoice', { p_mandate: id, p_description: description, p_entity: entity });
  if (error) redirect(`${INVOICES}?${new URLSearchParams({ chyba: friendlyError(error.message) }).toString()}#na-vystavenie`);
  revalidatePath(INVOICES);
  redirect(`${INVOICES}${String(invoice)}/?${new URLSearchParams({ ok: 'Faktúra je vystavená. Stiahnite ju ako PDF a pošlite klientovi.' }).toString()}`);
}

/** Admin označí faktúru ako uhradenú alebo omyl vráti (mark_invoice_paid, 0022). */
export async function setInvoicePaid(data: FormData): Promise<void> {
  const id = text(data, 'id');
  if (!UUID.test(id)) redirect(back(INVOICES, { chyba: GENERIC }));
  const paid = text(data, 'paid') === '1';
  const supa = await crmClient();
  const { error } = await supa.rpc('mark_invoice_paid', { p_invoice: id, p_paid: paid });
  const target = `${INVOICES}${id}/`;
  if (error) redirect(`${target}?${new URLSearchParams({ chyba: friendlyError(error.message) }).toString()}`);
  revalidatePath(INVOICES);
  redirect(`${target}?${new URLSearchParams({ ok: paid ? 'Faktúra je označená ako uhradená.' : 'Faktúra je vrátená medzi neuhradené.' }).toString()}`);
}

const CREDITS = '/crm/dobropisy/';

/** Maklér (alebo admin) požiada o dobropis k faktúre. Pravidlá a zostatok kontroluje request_credit (0022). */
export async function requestCredit(data: FormData): Promise<void> {
  const id = text(data, 'id');
  if (!UUID.test(id)) redirect(back(INVOICES, { chyba: GENERIC }));
  const target = `${INVOICES}${id}/`;
  const amount = parseAmount(text(data, 'amount'));
  if (amount !== null && (Number.isNaN(amount) || amount <= 0)) redirect(`${target}?${new URLSearchParams({ chyba: 'Suma dobropisu je vyššia ako zostatok faktúry' }).toString()}#dobropis`);
  const supa = await crmClient();
  const { error } = await supa.rpc('request_credit', { p_invoice: id, p_reason: text(data, 'reason'), p_amount: amount });
  if (error) redirect(`${target}?${new URLSearchParams({ chyba: friendlyError(error.message) }).toString()}#dobropis`);
  revalidatePath(CREDITS);
  redirect(`${CREDITS}?${new URLSearchParams({ ok: 'Žiadosť o dobropis je odoslaná, čaká na schválenie adminom.' }).toString()}`);
}

/** Admin schváli (vystaví sa dobropis) alebo zamietne žiadosť o dobropis (decide_credit, 0022). */
export async function decideCredit(data: FormData): Promise<void> {
  const id = text(data, 'id');
  if (!UUID.test(id)) redirect(back(CREDITS, { chyba: GENERIC }));
  const approve = text(data, 'approve') === '1';
  const supa = await crmClient();
  const { data: credit, error } = await supa.rpc('decide_credit', { p_request: id, p_approve: approve, p_note: text(data, 'note') || null });
  if (error) redirect(`${CREDITS}?${new URLSearchParams({ chyba: friendlyError(error.message) }).toString()}`);
  revalidatePath(CREDITS);
  revalidatePath(INVOICES);
  if (approve && credit) redirect(`${INVOICES}${String(credit)}/?${new URLSearchParams({ ok: 'Dobropis je vystavený. Stiahnite ho ako PDF a pošlite klientovi.' }).toString()}`);
  redirect(`${CREDITS}?${new URLSearchParams({ ok: 'Žiadosť je zamietnutá.' }).toString()}`);
}

const BROKER_INVOICES = '/crm/faktury/makleri/';

/** Admin prijme alebo vráti faktúru makléra (review_broker_invoice, 0023). Pri vrátení treba uviesť dôvod. */
export async function reviewBrokerInvoice(data: FormData): Promise<void> {
  const id = text(data, 'id');
  if (!UUID.test(id)) redirect(back(BROKER_INVOICES, { chyba: GENERIC }));
  const accept = text(data, 'accept') === '1';
  const supa = await crmClient();
  const { error } = await supa.rpc('review_broker_invoice', { p_id: id, p_accept: accept, p_note: text(data, 'note') || null });
  if (error) redirect(`${BROKER_INVOICES}?${new URLSearchParams({ chyba: friendlyError(error.message) }).toString()}`);
  revalidatePath(BROKER_INVOICES);
  redirect(`${BROKER_INVOICES}?${new URLSearchParams({ ok: accept ? 'Faktúra makléra je prijatá.' : 'Faktúra makléra je vrátená.' }).toString()}`);
}

const DOCUMENTS = '/crm/doklady/';

/** Maklér alebo admin označí doklad ako prijatý, nepotrebný (s dôvodom) alebo chýbajúci (set_mandate_document, 0024). */
export async function setMandateDocument(data: FormData): Promise<void> {
  const id = text(data, 'id');
  const code = text(data, 'code');
  const status = text(data, 'status');
  if (!UUID.test(id)) redirect(back(DOCUMENTS, { chyba: GENERIC }));
  const page = `${DOCUMENTS}${id}/`;
  if (!isSettable(status) || !/^[a-z0-9_-]{1,80}$/.test(code)) redirect(back(page, { chyba: GENERIC }));
  const supa = await crmClient();
  const { error } = await supa.rpc('set_mandate_document', { p_mandate: id, p_code: code, p_status: status, p_note: text(data, 'note') || null });
  if (error) redirect(`${page}?${new URLSearchParams({ chyba: friendlyError(error.message) }).toString()}#d-${code}`);
  revalidatePath(DOCUMENTS);
  redirect(`${page}?${new URLSearchParams({ ok: 'Uložené.' }).toString()}#d-${code}`);
}

/** Admin skontroluje doklad alebo kontrolu zruší (check_mandate_document, 0024). */
export async function checkMandateDocument(data: FormData): Promise<void> {
  const id = text(data, 'id');
  const code = text(data, 'code');
  if (!UUID.test(id)) redirect(back(DOCUMENTS, { chyba: GENERIC }));
  const page = `${DOCUMENTS}${id}/`;
  if (!/^[a-z0-9_-]{1,80}$/.test(code)) redirect(back(page, { chyba: GENERIC }));
  const supa = await crmClient();
  const ok = text(data, 'ok') === '1';
  const { error } = await supa.rpc('check_mandate_document', { p_mandate: id, p_code: code, p_ok: ok });
  if (error) redirect(`${page}?${new URLSearchParams({ chyba: friendlyError(error.message) }).toString()}#d-${code}`);
  revalidatePath(DOCUMENTS);
  redirect(`${page}?${new URLSearchParams({ ok: ok ? 'Doklad je skontrolovaný.' : 'Kontrola doklad zrušená.' }).toString()}#d-${code}`);
}

const AML = '/crm/aml/';

/** Maklér alebo admin uloží AML / KYC záznam (save_aml_check, 0025). Pole „aid“ prázdne = nový záznam. */
export async function saveAmlCheck(data: FormData): Promise<void> {
  const id = text(data, 'id');
  const aid = text(data, 'aid');
  if (!UUID.test(id) || (aid && !UUID.test(aid))) redirect(back(AML, { chyba: GENERIC }));
  const page = `${AML}${id}/`;
  const party = text(data, 'party');
  const method = text(data, 'method');
  const risk = text(data, 'risk');
  if (!isParty(party) || !isRisk(risk) || (method && !isMethod(method))) redirect(back(page, { chyba: GENERIC }));
  const supa = await crmClient();
  const { error } = await supa.rpc('save_aml_check', {
    p_mandate: id, p_id: aid || null, p_party: party, p_label: text(data, 'label'),
    p_questionnaire: data.get('questionnaire') === '1', p_verified: data.get('verified') === '1',
    p_method: method || null, p_risk: risk, p_note: text(data, 'note') || null,
  });
  if (error) redirect(back(page, { chyba: friendlyError(error.message) }));
  revalidatePath(AML);
  redirect(back(page, { ok: 'Uložené.' }));
}

/** Zmazanie AML / KYC záznamu (delete_aml_check, 0025). */
export async function deleteAmlCheck(data: FormData): Promise<void> {
  const id = text(data, 'id');
  const aid = text(data, 'aid');
  if (!UUID.test(id) || !UUID.test(aid)) redirect(back(AML, { chyba: GENERIC }));
  const page = `${AML}${id}/`;
  const supa = await crmClient();
  const { error } = await supa.rpc('delete_aml_check', { p_id: aid });
  if (error) redirect(back(page, { chyba: friendlyError(error.message) }));
  revalidatePath(AML);
  redirect(back(page, { ok: 'Záznam je zmazaný.' }));
}

/** Admin schváli, zamietne alebo vráti AML / KYC záznam na kontrolu (review_aml_check, 0025). */
export async function reviewAmlCheck(data: FormData): Promise<void> {
  const id = text(data, 'id');
  const aid = text(data, 'aid');
  const decision = text(data, 'decision');
  if (!UUID.test(id) || !UUID.test(aid) || !isDecision(decision)) redirect(back(AML, { chyba: GENERIC }));
  const page = `${AML}${id}/`;
  const supa = await crmClient();
  const { error } = await supa.rpc('review_aml_check', { p_id: aid, p_decision: decision, p_note: text(data, 'note') || null });
  if (error) redirect(back(page, { chyba: friendlyError(error.message) }));
  revalidatePath(AML);
  redirect(back(page, { ok: decision === 'schvaleny' ? 'Záznam je schválený.' : decision === 'zamietnuty' ? 'Záznam je zamietnutý.' : 'Záznam čaká na kontrolu.' }));
}

/** Označí moje upozornenia ako prečítané (mark_notifications_read, 0026). Bez „id“ všetky. */
export async function markNotificationsRead(data: FormData): Promise<void> {
  const id = text(data, 'id');
  if (id && !UUID.test(id)) redirect(back('/crm/notifikacie/', { chyba: GENERIC }));
  const supa = await crmClient();
  const { error } = await supa.rpc('mark_notifications_read', { p_id: id || null });
  if (error) redirect(back('/crm/notifikacie/', { chyba: friendlyError(error.message) }));
  revalidatePath('/crm', 'layout');
  redirect('/crm/notifikacie/');
}

const CLIENTS = '/crm/klienti/';

/** Pridá poznámku ke klientovi (add_client_note, 0027). */
export async function addClientNote(data: FormData): Promise<void> {
  const id = text(data, 'id');
  if (!UUID.test(id)) redirect(back(CLIENTS, { chyba: GENERIC }));
  const page = `${CLIENTS}${id}/`;
  const supa = await crmClient();
  const { error } = await supa.rpc('add_client_note', { p_client: id, p_body: text(data, 'body') });
  if (error) redirect(back(page, { chyba: friendlyError(error.message) }));
  revalidatePath(page);
  redirect(back(page, { ok: 'Poznámka je uložená.' }));
}

/** Zmaže poznámku (delete_client_note, 0027). */
export async function deleteClientNote(data: FormData): Promise<void> {
  const id = text(data, 'id');
  const note = text(data, 'note');
  if (!UUID.test(id) || !UUID.test(note)) redirect(back(CLIENTS, { chyba: GENERIC }));
  const page = `${CLIENTS}${id}/`;
  const supa = await crmClient();
  const { error } = await supa.rpc('delete_client_note', { p_id: note });
  if (error) redirect(back(page, { chyba: friendlyError(error.message) }));
  revalidatePath(page);
  redirect(back(page, { ok: 'Poznámka je zmazaná.' }));
}

/** Upraví údaje klienta (update_client, 0061); duplicitu kontroluje databáza v celej kancelárii. */
export async function updateClient(data: FormData): Promise<void> {
  const id = text(data, 'id');
  if (!UUID.test(id)) redirect(back(CLIENTS, { chyba: GENERIC }));
  const edit = `${CLIENTS}${id}/upravit/`;
  const supa = await crmClient();
  const submitted = Object.fromEntries(CLIENT_EDIT_FIELDS.map((f) => [f, f === 'is_company' ? (text(data, f) === '1' ? '1' : '') : text(data, f)])) as ClientEditValues;
  let values = submitted;
  // Úprava z dvoch okien naraz: nezmenené polia sa berú z aktuálneho záznamu, aby sa zmena z druhého okna ticho nestratila.
  if (data.has('orig_full_name')) {
    const orig = Object.fromEntries(CLIENT_EDIT_FIELDS.map((f) => [f, text(data, `orig_${f}`)])) as ClientEditValues;
    const { data: cur } = await supa.from('clients').select('full_name, phone, email, address, company_name, is_company, birth_date').eq('id', id).maybeSingle();
    if (cur) {
      const c = cur as { full_name: string; phone: string | null; email: string | null; address: string | null; company_name: string | null; is_company: boolean | null; birth_date: string | null };
      const current: ClientEditValues = { full_name: c.full_name, phone: c.phone ?? '', email: c.email ?? '', address: c.address ?? '', company_name: c.company_name ?? '', is_company: c.is_company ? '1' : '', birth_date: c.birth_date ?? '' };
      const merged = mergeClientEdit(orig, current, submitted);
      if (merged.conflicts.length > 0) {
        redirect(back(edit, { chyba: `Klienta medzitým zmenil niekto iný (${merged.conflicts.map((f) => CLIENT_FIELD_LABEL[f]).join(', ')}). Údaje sú načítané znova, skontrolujte ich a uložte.` }));
      }
      values = merged.values;
    }
  }
  const isCompany = values.is_company === '1';
  const { error } = await supa.rpc('update_client', {
    p_client: id, p_name: values.full_name, p_phone: values.phone, p_email: values.email,
    p_address: values.address, p_is_company: isCompany, p_company: values.company_name,
  });
  if (error) redirect(back(edit, { chyba: friendlyError(error.message) }));
  // Dátum narodenia (nepovinný): prázdne pole ho zmaže. Zlyhanie dátumu nezruší uloženie ostatných údajov.
  const birth = parseBirthInput(values.birth_date);
  if (birth === undefined) redirect(back(edit, { chyba: 'Dátum narodenia zadajte ako dátum. Ostatné údaje sú uložené.' }));
  const { error: birthErr } = await supa.rpc('set_client_birth', { p_client: id, p_birth: birth });
  if (birthErr) redirect(back(edit, { chyba: `${friendlyError(birthErr.message)} Ostatné údaje sú uložené.` }));
  revalidatePath(CLIENTS);
  redirect(back(`${CLIENTS}${id}/`, { ok: 'Klient je uložený.' }));
}

/** Zmaže klienta (delete_client, 0061). Vyžaduje potvrdenie; klienta s náborom, dokumentom, faktúrou alebo ocenením databáza nezmaže. */
export async function deleteClient(data: FormData): Promise<void> {
  const id = text(data, 'id');
  if (!UUID.test(id)) redirect(back(CLIENTS, { chyba: GENERIC }));
  const edit = `${CLIENTS}${id}/upravit/`;
  if (text(data, 'confirm') !== '1') redirect(back(edit, { chyba: 'Potvrďte, že klienta naozaj chcete zmazať.' }));
  const supa = await crmClient();
  const { error } = await supa.rpc('delete_client', { p_client: id });
  if (error) redirect(back(edit, { chyba: friendlyError(error.message) }));
  revalidatePath(CLIENTS);
  redirect(back(CLIENTS, { ok: 'Klient je zmazaný.' }));
}

/** Anonymizuje klienta na žiadosť (anonymize_client, 0061); údaje sa nevratne zmažú. */
export async function anonymizeClient(data: FormData): Promise<void> {
  const id = text(data, 'id');
  if (!UUID.test(id)) redirect(back(CLIENTS, { chyba: GENERIC }));
  const edit = `${CLIENTS}${id}/upravit/`;
  if (text(data, 'confirm') !== '1') redirect(back(edit, { chyba: 'Potvrďte, že klienta naozaj chcete anonymizovať.' }));
  const supa = await crmClient();
  const { error } = await supa.rpc('anonymize_client', { p_client: id });
  if (error) redirect(back(edit, { chyba: friendlyError(error.message) }));
  revalidatePath(CLIENTS);
  redirect(back(CLIENTS, { ok: 'Klient je anonymizovaný.' }));
}

/** Admin pridelí klienta maklérovi (assign_client, 0027). */
export async function assignClient(data: FormData): Promise<void> {
  const id = text(data, 'id');
  const owner = text(data, 'owner');
  if (!UUID.test(id) || !UUID.test(owner)) redirect(back(CLIENTS, { chyba: GENERIC }));
  const page = `${CLIENTS}${id}/`;
  const supa = await crmClient();
  const { error } = await supa.rpc('assign_client', { p_client: id, p_owner: owner });
  if (error) redirect(back(page, { chyba: friendlyError(error.message) }));
  revalidatePath(CLIENTS);
  redirect(back(page, { ok: 'Klient je pridelený.' }));
}

/** Zmazanie dokumentu náboru: databáza overí, kto smie (nahrávateľ, admin), potom sa zmaže aj objekt z úložiska. */
export async function deleteMandateFile(data: FormData): Promise<void> {
  const id = text(data, 'id');
  const target = safeBack(text(data, 'back'), '/crm/');
  if (!UUID.test(id)) redirect(back(target, { chyba: GENERIC }));
  const { supa } = await requireStaff('broker', 'admin', 'lawyer');
  const { data: path, error } = await supa.rpc('delete_mandate_file', { p_id: id });
  if (error) redirect(`${back(target, { chyba: friendlyError(error.message) })}#dokumentacia`);
  if (typeof path === 'string') await removePrivateFile(MANDATE_FILE_BUCKET, path);
  redirect(`${back(target, { ok: 'Dokument je zmazaný.' })}#dokumentacia`);
}

/** Maklér odošle nábor s podkladmi právnikovi na vypracovanie zmluvy. */
export async function sendToLegal(data: FormData): Promise<void> {
  const id = text(data, 'id');
  const kind = text(data, 'kind');
  const instructions = text(data, 'instructions');
  const page = mandatePage(id, 'dokumentacia');
  if (!UUID.test(id) || !isContractKind(kind)) redirect(back('/crm/nabory/', { chyba: GENERIC }));
  if (instructions.length > 2000) redirect(`${back(page, { chyba: 'Pokyny sú príliš dlhé.' })}#dokumentacia`);
  const { supa } = await requireStaff('broker', 'admin');
  const { data: requestId, error } = await supa.rpc('send_to_legal', { p_mandate: id, p_kind: kind, p_instructions: instructions || null });
  if (error) redirect(`${back(page, { chyba: friendlyError(error.message) })}#dokumentacia`);
  // E-mail právnikovi (čo vypracovať a dokedy). Chyba odoslania žiadosť nezruší.
  let mailed = 0;
  if (typeof requestId === 'string' && UUID.test(requestId)) {
    const [{ data: m }, { data: dl }] = await Promise.all([
      supa.from('mandates').select('title, broker:staff(full_name)').eq('id', id).maybeSingle(),
      supa.from('mandate_deadlines').select('kind, due_date, label').eq('mandate_id', id).order('due_date'),
    ]);
    const r = m as { title: string; broker: { full_name: string } | { full_name: string }[] | null } | null;
    const broker = Array.isArray(r?.broker) ? r?.broker[0] : r?.broker;
    mailed = await sendLegalMail({
      requestId, mandateTitle: r?.title ?? 'bez názvu', kind, instructions: instructions || null, brokerName: broker?.full_name ?? null,
      deadlines: (dl ?? []) as { kind: DeadlineKind; due_date: string; label: string | null }[],
    });
  }
  redirect(`${back(page, { ok: mailed > 0 ? 'Žiadosť je odoslaná právnikovi, dostal aj e-mail.' : 'Žiadosť je odoslaná právnikovi.' })}#dokumentacia`);
}

/** Krok žiadosti o zmluvu: právnik prevezme, vráti alebo dokončí; maklér doplní a odošle znova alebo zruší. */
export async function legalStep(data: FormData): Promise<void> {
  const id = text(data, 'id');
  const action = text(data, 'action');
  const target = safeBack(text(data, 'back'), '/crm/');
  if (!UUID.test(id) || !['take', 'return', 'complete', 'resubmit', 'cancel'].includes(action)) redirect(back(target, { chyba: GENERIC }));
  const { supa } = await requireStaff('broker', 'admin', 'lawyer');
  const { error } = await supa.rpc('legal_step', { p_id: id, p_action: action, p_note: text(data, 'note').slice(0, 2000) || null });
  if (error) redirect(`${back(target, { chyba: friendlyError(error.message) })}#dokumentacia`);
  const ok = { take: 'Žiadosť je prevzatá.', return: 'Žiadosť je vrátená makléravi.', complete: 'Zmluva je označená ako vypracovaná.', resubmit: 'Žiadosť je odoslaná znova.', cancel: 'Žiadosť je zrušená.' }[action];
  redirect(`${back(target, { ok: ok ?? 'Hotovo.' })}#dokumentacia`);
}

const TASKS = '/crm/ulohy/';

/** Pridá úlohu (add_crm_task, 0045). Maklér si ju pridá sám, admin môže zadať makléra. */
export async function addTask(data: FormData): Promise<void> {
  const due = parseDue(text(data, 'due'));
  if (due === undefined) redirect(back(TASKS, { chyba: 'Termín zadajte ako dátum.' }));
  const time = parseTime(text(data, 'time'));
  if (time === undefined) redirect(back(TASKS, { chyba: 'Čas zadajte ako HH:MM.' }));
  const client = text(data, 'client');
  const mandate = text(data, 'mandate');
  const owner = text(data, 'owner');
  if ((client && !UUID.test(client)) || (mandate && !UUID.test(mandate)) || (owner && !UUID.test(owner))) redirect(back(TASKS, { chyba: GENERIC }));
  const supa = await crmClient();
  const { error } = await supa.rpc('add_crm_task', {
    p_title: text(data, 'title'), p_due: due, p_note: text(data, 'note') || null,
    p_client: client || null, p_mandate: mandate || null, p_owner: owner || null, p_time: time,
  });
  if (error) redirect(back(TASKS, { chyba: friendlyError(error.message) }));
  revalidatePath('/crm', 'layout');
  const named = (await loadNameMasker(supa))(text(data, 'title')).hits > 0;
  redirect(back(TASKS, { ok: named ? `Úloha je uložená. ${TASK_NAME_WARNING}` : 'Úloha je uložená.' }));
}

/** Adresa Kalendára so zachovaným pohľadom (len overené hodnoty z formulára, nie voľné presmerovanie). */
function calendarPage(data: FormData, params: Record<string, string> = {}): string {
  const v = text(data, 'v'), m = text(data, 'm'), d = text(data, 'd');
  const q: Record<string, string> = {};
  if (isCalView(v)) q.v = v;
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) q.m = m;
  if (d && parseDay(d, '') === d) q.d = d;
  return back('/crm/kalendar/', { ...q, ...params });
}

/** Pridá alebo upraví vlastnú udalosť v Kalendári (save_crm_event, 0077). */
export async function saveEvent(data: FormData): Promise<void> {
  const id = text(data, 'id');
  const start = parseDue(text(data, 'start'));
  const end = parseDue(text(data, 'end') || text(data, 'start'));
  const startTime = parseTime(text(data, 'start_time'));
  const endTime = parseTime(text(data, 'end_time'));
  const category = text(data, 'category');
  if (id && !UUID.test(id)) redirect(calendarPage(data, { chyba: GENERIC }));
  if (!start || !end) redirect(calendarPage(data, { chyba: 'Dátum zadajte ako dátum.' }));
  if (startTime === undefined || endTime === undefined) redirect(calendarPage(data, { chyba: 'Čas zadajte ako HH:MM.' }));
  if (!isEventCategory(category)) redirect(calendarPage(data, { chyba: GENERIC }));
  const client = text(data, 'client'); const mandate = text(data, 'mandate');
  if ((client && !UUID.test(client)) || (mandate && !UUID.test(mandate))) redirect(calendarPage(data, { chyba: GENERIC }));
  const supa = await crmClient();
  const { error } = await supa.rpc('save_crm_event', {
    p_id: id || null, p_title: text(data, 'title'), p_category: category, p_start: start, p_end: end,
    p_start_time: startTime, p_end_time: endTime, p_note: text(data, 'note') || null,
    p_client: client || null, p_mandate: mandate || null,
  });
  if (error) redirect(calendarPage(data, { chyba: friendlyError(error.message) }));
  revalidatePath('/crm/kalendar', 'page');
  redirect(calendarPage(data, { ok: id ? 'Udalosť je upravená.' : 'Udalosť je uložená.' }));
}

/** Zmaže vlastnú udalosť (delete_crm_event, 0077). */
export async function deleteEvent(data: FormData): Promise<void> {
  const id = text(data, 'id');
  if (!UUID.test(id)) redirect(calendarPage(data, { chyba: GENERIC }));
  const supa = await crmClient();
  const { error } = await supa.rpc('delete_crm_event', { p_id: id });
  if (error) redirect(calendarPage(data, { chyba: friendlyError(error.message) }));
  revalidatePath('/crm/kalendar', 'page');
  redirect(calendarPage(data, { ok: 'Udalosť je zmazaná.' }));
}

/** Splní alebo znovu otvorí úlohu (set_crm_task_done, 0045). */
export async function setTaskDone(data: FormData): Promise<void> {
  const id = text(data, 'id');
  if (!UUID.test(id)) redirect(back(TASKS, { chyba: GENERIC }));
  const supa = await crmClient();
  const { error } = await supa.rpc('set_crm_task_done', { p_id: id, p_done: text(data, 'done') === '1' });
  if (error) redirect(back(TASKS, { chyba: friendlyError(error.message) }));
  revalidatePath('/crm', 'layout');
  redirect(TASKS);
}

/** Zmaže úlohu (delete_crm_task, 0045). */
export async function deleteTask(data: FormData): Promise<void> {
  const id = text(data, 'id');
  if (!UUID.test(id)) redirect(back(TASKS, { chyba: GENERIC }));
  const supa = await crmClient();
  const { error } = await supa.rpc('delete_crm_task', { p_id: id });
  if (error) redirect(back(TASKS, { chyba: friendlyError(error.message) }));
  revalidatePath('/crm', 'layout');
  redirect(back(TASKS, { ok: 'Úloha je zmazaná.' }));
}

/** Uloží zhrnutie obhliadky ako poznámku k náboru a ďalší krok ako úlohu (add_crm_task, 0045). Obe veci maklér predtým skontroloval vo formulári. */
export async function saveVisit(data: FormData): Promise<void> {
  const id = text(data, 'id');
  const summary = text(data, 'summary');
  const step = text(data, 'next_step');
  const due = parseDue(text(data, 'due'));
  const time = parseTime(text(data, 'time'));
  const message = text(data, 'message');
  const remind = text(data, 'remind') === '1' && message.length > 0;
  if (message.length > FOLLOW_UP_MAX) redirect(back('/crm/nabory/', { chyba: GENERIC }));
  if (!UUID.test(id) || summary.length === 0 || summary.length > 1500 || step.length > 200 || due === undefined || time === undefined || (time !== null && due === null)) redirect(back('/crm/nabory/', { chyba: GENERIC }));
  const supa = await crmClient();
  const { data: auth } = await supa.auth.getUser();
  if (!auth.user) redirect(CRM_LOGIN);
  const { error } = await supa.from('mandate_notes').insert({ mandate_id: id, author: auth.user.id, body: `Obhliadka: ${summary}` });
  if (error) redirect(back(mandatePage(id, 'komunikacia'), { chyba: friendlyError(error.message) }));
  if (step) {
    const { error: taskError } = await supa.rpc('add_crm_task', { p_title: step, p_due: due, p_mandate: id, p_time: time });
    if (taskError) redirect(back(mandatePage(id, 'komunikacia'), { chyba: `Poznámka je uložená, ale úlohu sa nepodarilo vytvoriť: ${friendlyError(taskError.message)}` }));
    revalidatePath('/crm', 'layout');
  }
  if (remind) {
    // Správu klientovi posiela maklér sám; Rozia mu len pripomenie úlohu a nechá text v jej poznámke.
    const { error: followError } = await supa.rpc('add_crm_task', { p_title: FOLLOW_UP_TITLE, p_due: todayBratislava(), p_note: message, p_mandate: id });
    if (followError) redirect(back(mandatePage(id, 'komunikacia'), { chyba: `Poznámka je uložená, ale pripomienku správy sa nepodarilo vytvoriť: ${friendlyError(followError.message)}` }));
    revalidatePath('/crm', 'layout');
  }
  const what = step ? 'Poznámka z obhliadky a úloha sú uložené.' : 'Poznámka z obhliadky je uložená.';
  redirect(back(mandatePage(id, 'komunikacia'), { ok: remind ? `${what} Správu klientovi nájdete v Dnes na rade.` : what }));
}

/** Uloží spoluprácu a tipérstvo obchodného prípadu (save_case_terms, 0056). */
export async function saveCaseTerms(data: FormData): Promise<void> {
  const id = text(data, 'id');
  if (!UUID.test(id)) redirect(back('/crm/nabory/', { chyba: GENERIC }));
  const page = mandatePage(id);
  const parsed = parseCaseForm({ cooperation: text(data, 'cooperation'), share: text(data, 'share'), tip: text(data, 'tip'), tip_pct: text(data, 'tip_pct') });
  if (!parsed.ok) redirect(back(page, { chyba: parsed.error }));
  const supa = await crmClient();
  // Tipér: vybraný zo zoznamu, alebo nový (externý meno + kontakt, alebo kolega). Nový sa pridá len pri zapnutom tipérstve.
  let tipper = text(data, 'tipper');
  if (parsed.tip && tipper === 'new') {
    const kind = text(data, 'new_kind') === 'kolega' ? 'kolega' : 'externy';
    const staffId = text(data, 'new_staff');
    if (kind === 'kolega' && !UUID.test(staffId)) redirect(back(page, { chyba: 'Vyberte kolegu, ktorý je tipér.' }));
    if (kind === 'externy' && text(data, 'new_name').length < 2) redirect(back(page, { chyba: 'Zadajte meno tipéra.' }));
    const { data: created, error: addErr } = await supa.rpc('add_tipper', { p_kind: kind, p_name: text(data, 'new_name'), p_staff: kind === 'kolega' ? staffId : null, p_contact: text(data, 'new_contact') || null });
    if (addErr) redirect(back(page, { chyba: friendlyError(addErr.message) }));
    tipper = String(created);
  }
  if (tipper && !UUID.test(tipper)) redirect(back(page, { chyba: GENERIC }));
  const { error } = await supa.rpc('save_case_terms', { p_mandate: id, p_cooperation: parsed.cooperation, p_share: parsed.share, p_tip: parsed.tip, p_tip_pct: parsed.tipPct, p_tipper: parsed.tip && tipper ? tipper : null });
  if (error) redirect(back(page, { chyba: friendlyError(error.message) }));
  revalidatePath(page);
  redirect(back(page, { ok: 'Obchodný prípad je uložený.' }));
}

/** Admin vypne alebo zapne tipéra (set_tipper_active, 0063). */
export async function setTipperActive(data: FormData): Promise<void> {
  await requireStaff('admin');
  const id = text(data, 'id');
  const SETTINGS = '/crm/nastavenia/';
  if (!UUID.test(id)) redirect(back(SETTINGS, { chyba: GENERIC }));
  const supa = await crmClient();
  const active = text(data, 'active') === '1';
  const { error } = await supa.rpc('set_tipper_active', { p_id: id, p_active: active });
  if (error) redirect(back(SETTINGS, { chyba: friendlyError(error.message) }));
  redirect(back(SETTINGS, { ok: active ? 'Tipér je zapnutý.' : 'Tipér je vypnutý, na starých prípadoch ostáva.' }));
}

/** Uloží kritérium, čo klient hľadá (save_client_wish, 0046). */
export async function saveClientWish(data: FormData): Promise<void> {
  const id = text(data, 'id');
  if (!UUID.test(id)) redirect(back(CLIENTS, { chyba: GENERIC }));
  // Z formulára Pridať dopyt (/crm/dopyty/novy/) sa vraciame do zoznamu Dopyty, z detailu klienta na klienta.
  const page = text(data, 'from') === 'dopyty' ? '/crm/dopyty/' : `${CLIENTS}${id}/`;
  const parsed = parseWishForm({
    transaction: text(data, 'transaction'), type: text(data, 'type'), localities: text(data, 'localities'),
    price_min: text(data, 'price_min'), price_max: text(data, 'price_max'), area_min: text(data, 'area_min'), rooms_min: text(data, 'rooms_min'),
  });
  if ('error' in parsed) redirect(back(page, { chyba: parsed.error }));
  const supa = await crmClient();
  const { error } = await supa.rpc('save_client_wish', {
    p_client: id, p_transaction: parsed.transaction, p_type: parsed.type, p_localities: parsed.localities,
    p_price_min: parsed.priceMin, p_price_max: parsed.priceMax, p_area_min: parsed.areaMin, p_rooms_min: parsed.roomsMin,
  });
  if (error) redirect(back(page, { chyba: friendlyError(error.message) }));
  revalidatePath(page);
  redirect(back(page, page === '/crm/dopyty/' ? { ok: 'Dopyt je uložený.', klient: id } : { ok: 'Kritérium je uložené.' }));
}

/** Zmaže kritérium (delete_client_wish, 0046). */
export async function deleteClientWish(data: FormData): Promise<void> {
  const id = text(data, 'id');
  const wish = text(data, 'wish');
  if (!UUID.test(id) || !UUID.test(wish)) redirect(back(CLIENTS, { chyba: GENERIC }));
  const page = `${CLIENTS}${id}/`;
  const supa = await crmClient();
  const { error } = await supa.rpc('delete_client_wish', { p_id: wish });
  if (error) redirect(back(page, { chyba: friendlyError(error.message) }));
  revalidatePath(page);
  redirect(back(page, { ok: 'Kritérium je zmazané.' }));
}

/**
 * Pošle klientovi výber zhodných ponúk e-mailom (kanál „email“) alebo len označí, že ste ich poslali inak („rucne“). Zápis robí
 * record_offer_sends (0051), ktorý stráži vlastníka klienta, aktívnosť ponuky aj limit; keď e-mail neodíde, zápis sa vráti.
 */
export async function sendOfferSelection(data: FormData): Promise<void> {
  const id = text(data, 'id');
  if (!UUID.test(id)) redirect(back(CLIENTS, { chyba: GENERIC }));
  const page = `${CLIENTS}${id}/`;
  const channel = text(data, 'channel') === 'rucne' ? 'rucne' : 'email';
  const ids = [...new Set(data.getAll('listing').map((v) => String(v)))].filter((v) => UUID.test(v));
  if (ids.length === 0) redirect(back(page, { chyba: 'Vyberte aspoň jednu ponuku' }));
  if (ids.length > 10) redirect(back(page, { chyba: 'Najviac 10 ponúk naraz' }));
  const { me } = await requireStaff('broker', 'admin');
  const supa = await crmClient();
  const { data: c } = await supa.from('clients').select('full_name, email, anonymized_at').eq('id', id).maybeSingle();
  if (!c) redirect(back(CLIENTS, { chyba: GENERIC }));
  const client = c as { full_name: string; email: string | null; anonymized_at: string | null };
  if (channel === 'email' && !client.email) redirect(back(page, { chyba: 'Klient nemá e-mail. Označte výber ako odoslaný ručne.' }));
  const { data: lData } = await supa.from('crm_listings')
    .select('id, title, locality, price, price_on_request, area_m2, rooms, source_url').in('id', ids).eq('status', 'aktivny');
  const rows = (lData ?? []) as (OfferMailItem & { id: string; source_url: string | null })[];
  if (rows.length !== ids.length) redirect(back(page, { chyba: 'Ponuka nie je aktívna' }));
  const { error } = await supa.rpc('record_offer_sends', { p_client: id, p_listings: ids, p_channel: channel });
  if (error) redirect(back(page, { chyba: friendlyError(error.message) }));
  if (channel === 'email') {
    const sent = await sendOfferMail(client.email as string, me.email, client.full_name, me.fullName, rows.map((r) => ({ ...r, url: r.source_url })));
    if (!sent) {
      await supa.rpc('revert_offer_sends', { p_client: id, p_listings: ids });
      redirect(back(page, { chyba: 'E-mail sa nepodarilo odoslať, skúste to znova alebo označte výber ako odoslaný ručne.' }));
    }
  }
  revalidatePath(page);
  redirect(back(page, { ok: channel === 'email' ? 'Výber ste poslali klientovi e-mailom.' : 'Výber je označený ako odoslaný.' }));
}

/** Odošle správu predávajúcemu (klientovi nábora) e-mailom. Text maklér predtým skontroloval a upravil vo formulári; po odoslaní sa to zapíše ako poznámka k náboru. */
export async function sendSellerReport(data: FormData): Promise<void> {
  const id = text(data, 'id');
  const body = String(data.get('body') ?? '').replace(/\r\n/g, '\n').trim();
  if (!UUID.test(id)) redirect(back('/crm/nabory/', { chyba: GENERIC }));
  const page = mandatePage(id, 'komunikacia');
  if (body.length === 0 || body.length > SELLER_REPORT_MAX) redirect(back(page, { chyba: 'Správa je prázdna alebo príliš dlhá.' }));
  const { me } = await requireStaff('broker', 'admin');
  const supa = await crmClient();
  const { data: m } = await supa.from('mandates').select('id, status, anonymized_at, client:clients(email)').eq('id', id).maybeSingle();
  const row = m as { status: string; anonymized_at: string | null; client: { email: string | null } | { email: string | null }[] | null } | null;
  const email = (Array.isArray(row?.client) ? row?.client[0] : row?.client)?.email ?? null;
  if (!row || row.anonymized_at) redirect(back('/crm/nabory/', { chyba: GENERIC }));
  if (!email) redirect(back(page, { chyba: 'Klient nemá e-mail. Použite Kopírovať alebo SMS.' }));
  const sent = await sendSellerReportMail(email as string, me.email, 'Ako sa darí predaju Vašej nehnuteľnosti', body);
  if (!sent) redirect(back(page, { chyba: 'E-mail sa nepodarilo odoslať, skúste to znova alebo správu skopírujte.' }));
  const { data: auth } = await supa.auth.getUser();
  if (auth.user) await supa.from('mandate_notes').insert({ mandate_id: id, author: auth.user.id, body: 'Správa pre predávajúceho odoslaná e-mailom.' });
  revalidatePath(page);
  redirect(back(page, { ok: 'Správu ste poslali predávajúcemu e-mailom.' }));
}

/** Zmení zástupného majiteľa „Majiteľ neurčený (import)“ na skutočného klienta makléra (set_mandate_client, 0082). */
export async function setMandateClient(data: FormData): Promise<void> {
  const id = text(data, 'id');
  const client = text(data, 'client');
  if (!UUID.test(id) || !UUID.test(client)) redirect(back('/crm/nabory/', { chyba: GENERIC }));
  // Zo zoznamu „bez majiteľa“ sa maklér vracia späť na zoznam, aby mohol doplniť ďalšiu.
  const page = text(data, 'spat') === 'bez-majitela' ? UNOWNED_PAGE : mandatePage(id, 'strany');
  await requireStaff('broker', 'admin');
  const supa = await crmClient();
  const { error } = await supa.rpc('set_mandate_client', { p_mandate: id, p_client: client });
  if (error) redirect(back(page, { chyba: friendlyError(error.message) }));
  revalidatePath(page);
  revalidatePath('/crm/');
  redirect(back(page, { ok: 'Majiteľ náboru je zmenený.' }));
}

/** Nastaví alebo zruší cieľ makléra na aktuálny štvrťrok (set_broker_goal, 0047). */
export async function setBrokerGoal(data: FormData): Promise<void> {
  const page = '/crm/vykon/';
  const parsed = parseGoalForm(text(data, 'payout'), text(data, 'deals'));
  if ('error' in parsed) redirect(back(page, { chyba: parsed.error }));
  const supa = await crmClient();
  const { error } = await supa.rpc('set_broker_goal', { p_period: quarterOf(new Date()).key, p_payout: parsed.payout, p_deals: parsed.deals });
  if (error) redirect(back(page, { chyba: friendlyError(error.message) }));
  revalidatePath(page);
  redirect(back(page, { ok: parsed.payout === null && parsed.deals === null ? 'Cieľ je zrušený.' : 'Cieľ je uložený.' }));
}

/** Uloží záznam z hovoru ako poznámku ku klientovi (add_client_note) a voliteľne úlohu (add_crm_task). */
export async function saveCall(data: FormData): Promise<void> {
  const id = text(data, 'id');
  const summary = text(data, 'summary');
  const step = text(data, 'next_step');
  const due = parseDue(text(data, 'due'));
  const time = parseTime(text(data, 'time'));
  const message = text(data, 'message');
  const remind = text(data, 'remind') === '1' && message.length > 0;
  if (message.length > FOLLOW_UP_MAX) redirect(back('/crm/nabory/', { chyba: GENERIC }));
  if (!UUID.test(id) || summary.length === 0 || summary.length > 1500 || step.length > 200 || due === undefined || time === undefined || (time !== null && due === null)) redirect(back(CLIENTS, { chyba: GENERIC }));
  const page = `${CLIENTS}${id}/`;
  const supa = await crmClient();
  const { error } = await supa.rpc('add_client_note', { p_client: id, p_body: `Hovor: ${summary}` });
  if (error) redirect(back(page, { chyba: friendlyError(error.message) }));
  if (step) {
    const { error: taskError } = await supa.rpc('add_crm_task', { p_title: step, p_due: due, p_client: id, p_time: time });
    if (taskError) redirect(back(page, { chyba: `Poznámka je uložená, ale úlohu sa nepodarilo vytvoriť: ${friendlyError(taskError.message)}` }));
    revalidatePath('/crm', 'layout');
  }
  revalidatePath(page);
  redirect(back(page, { ok: step ? 'Poznámka z hovoru a úloha sú uložené.' : 'Poznámka z hovoru je uložená.' }));
}

/** Pridá alebo prepíše termín náboru (set_mandate_deadline, 0049). Prázdny dátum zruší termín druhu s jedným termínom. */
export async function saveDeadline(data: FormData): Promise<void> {
  const id = text(data, 'id');
  const kind = text(data, 'kind');
  const raw = text(data, 'date');
  const date = raw ? isoDateOrNull(raw) : null;
  if (!UUID.test(id) || !isDeadlineKind(kind) || (raw && !date)) redirect(back('/crm/nabory/', { chyba: GENERIC }));
  const supa = await crmClient();
  const { error } = await supa.rpc('set_mandate_deadline', { p_mandate: id, p_kind: kind, p_date: date, p_label: text(data, 'label') || null });
  if (error) redirect(back(mandatePage(id), { chyba: friendlyError(error.message) }));
  revalidatePath(mandatePage(id));
  revalidatePath('/crm/kalendar/');
  redirect(back(mandatePage(id), { ok: date ? 'Termín je uložený.' : 'Termín je zrušený.' }));
}

/** Zmaže termín náboru (delete_mandate_deadline, 0049). */
export async function deleteDeadline(data: FormData): Promise<void> {
  const id = text(data, 'id');
  const deadline = text(data, 'deadline');
  if (!UUID.test(id) || !UUID.test(deadline)) redirect(back('/crm/nabory/', { chyba: GENERIC }));
  const supa = await crmClient();
  const { error } = await supa.rpc('delete_mandate_deadline', { p_id: deadline });
  if (error) redirect(back(mandatePage(id), { chyba: friendlyError(error.message) }));
  revalidatePath(mandatePage(id));
  revalidatePath('/crm/kalendar/');
  redirect(back(mandatePage(id), { ok: 'Termín je zmazaný.' }));
}

export type ClientImportPreview = { error: string } | { items: { idx: number; status: string }[] };
export type ClientImportDone = { error: string } | { done: { imported: number; own: number; other: number; file: number; invalid: number } };

/** Náhľad importu klientov: databáza určí, ktorí sú noví a ktorí duplicitní (cudzieho klienta nezobrazí). */
export async function previewClientImport(rows: unknown): Promise<ClientImportPreview> {
  const { supa } = await requireStaff('broker', 'admin');
  const { data, error } = await supa.rpc('preview_client_import', { p_rows: sanitizeImportRows(rows) });
  if (error) return { error: friendlyError(error.message) };
  const list = Array.isArray(data) ? (data as { idx: number; status: string }[]) : [];
  return { items: list.map((x) => ({ idx: x.idx, status: x.status })) };
}

/** Naimportuje len nových klientov; kontrola duplicít sa v databáze zopakuje. */
export async function importClients(rows: unknown): Promise<ClientImportDone> {
  const { supa } = await requireStaff('broker', 'admin');
  const { data, error } = await supa.rpc('import_clients', { p_rows: sanitizeImportRows(rows) });
  if (error) return { error: friendlyError(error.message) };
  revalidatePath(CLIENTS);
  return { done: data as { imported: number; own: number; other: number; file: number; invalid: number } };
}

/**
 * Pridá jedného klienta (formulár Pridať nového klienta pri dopyte). Ide cez import_clients (0050), takže duplicity sa hľadajú
 * v celej kancelárii a cudzieho klienta nezobrazí. Potom sa vráti na formulár dopytu s vybraným klientom.
 */
export async function createClient(data: FormData): Promise<void> {
  const { supa } = await requireStaff('broker', 'admin');
  const row = [{ full_name: text(data, 'full_name'), phone: text(data, 'phone'), email: text(data, 'email'), address: text(data, 'address') }];
  const nabor = UUID.test(text(data, 'nabor')) ? text(data, 'nabor') : '';
  const toDetail = nabor !== '' && text(data, 'vrat') === 'detail';
  const toClient = nabor === '' && text(data, 'vrat') === 'klient';
  const fail = (m: string) => redirect(back('/crm/klienti/novy/', nabor ? { chyba: m, nabor, ...(toDetail ? { vrat: 'detail' } : {}) } : { chyba: m, ...(toClient ? { vrat: 'klient' } : {}) }));
  if (!row[0]!.full_name.trim()) fail('Zadajte meno klienta.');
  if (!row[0]!.phone.trim() && !row[0]!.email.trim()) fail('Zadajte telefón alebo e-mail klienta.');
  const { data: res, error } = await supa.rpc('import_clients', { p_rows: sanitizeImportRows(row) });
  if (error) fail(friendlyError(error.message));
  const done = res as { imported: number; other: number; invalid: number };
  if (done.invalid > 0) fail('Klienta sa nepodarilo uložiť, skontrolujte meno a kontakt.');
  if (done.other > 0) fail('Tento kontakt už v kancelárii eviduje iný maklér. Požiadajte admina o pridelenie klienta.');
  const { data: prev, error: prevError } = await supa.rpc('preview_client_import', { p_rows: sanitizeImportRows(row) });
  const found = Array.isArray(prev) ? (prev as { status: string; client_id: string | null }[])[0] : undefined;
  if (prevError || !found?.client_id) fail('Klient je uložený, vyberte ho v zozname klientov.');
  // import_clients zapisuje zdroj „csv-import“; ručne pridaný klient sa musí volať „Zadaný ručne“. Zlyhanie nevadí, ostane len starší popis.
  if (done.imported > 0) await supa.from('clients').update({ source: 'manual' }).eq('id', found!.client_id!).eq('source', 'csv-import');
  revalidatePath(CLIENTS);
  if (nabor) {
    // Nový klient rovno ako majiteľ náboru zo zoznamu „bez majiteľa“.
    const { error: setError } = await supa.rpc('set_mandate_client', { p_mandate: nabor, p_client: found!.client_id! });
    revalidatePath(UNOWNED_PAGE);
    revalidatePath('/crm/');
    // Z detailu náboru sa maklér vracia rovno do neho, nie na zoznam „bez majiteľa“.
    if (toDetail) { revalidatePath(`/crm/nabory/${nabor}/`); redirect(back(`/crm/nabory/${nabor}/?zalozka=strany`, setError ? { chyba: 'Klient je uložený, vyberte ho v zozname pri nehnuteľnosti. ' + friendlyError(setError.message) } : { ok: 'Klient je založený a nastavený ako majiteľ.' })); }
    redirect(back(UNOWNED_PAGE, setError ? { chyba: 'Klient je uložený, vyberte ho v zozname pri nehnuteľnosti. ' + friendlyError(setError.message) } : { ok: 'Klient je založený a nastavený ako majiteľ.' }));
  }
  // Z tlačidla + sa maklér vracia na kartu nového klienta, nie k dopytu.
  if (toClient) redirect(`/crm/klienti/${found!.client_id!}/`);
  redirect(back('/crm/dopyty/novy/', { klient: found!.client_id! }));
}

function sanitizeImportRows(rows: unknown): { full_name: string; phone: string; email: string; address: string }[] {
  if (!Array.isArray(rows)) return [];
  const s = (v: unknown) => (typeof v === 'string' ? v.slice(0, 300) : '');
  return rows.slice(0, 501).map((r) => {
    const o = (r ?? {}) as Record<string, unknown>;
    return { full_name: s(o.full_name), phone: s(o.phone), email: s(o.email), address: s(o.address) };
  });
}

/** Skryje na Prehľade rámček „Začíname“ (cookie na rok, nič sa neukladá do databázy). */
export async function hideStart(): Promise<void> {
  await requireStaff();
  (await cookies()).set(START_HIDDEN_COOKIE, '1', { path: '/crm/', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax', httpOnly: true, secure: true });
  revalidatePath('/crm/');
}

// ───────── Upozornenia do telefónu (0054) ─────────
export type PushResult = { ok: true } | { ok: false; error: string };

/** Uloží predplatné tohto zariadenia (z prehliadača po povolení upozornení). */
export async function savePushSubscription(raw: unknown): Promise<PushResult> {
  const sub = parseSubscription(raw);
  if (!sub) return { ok: false, error: 'Zariadenie nepodporuje upozornenia alebo ich neposlalo správne.' };
  const { supa } = await requireStaff();
  const { error } = await supa.rpc('save_push_subscription', { p_endpoint: sub.endpoint, p_p256dh: sub.p256dh, p_auth: sub.auth });
  return error ? { ok: false, error: friendlyError(error.message) } : { ok: true };
}

/** Ktoré druhy upozornení chce toto zariadenie (nový dopyt, nová zhoda s klientom, ranný prehľad). */
export async function setPushKinds(endpoint: string, lead: boolean, match: boolean, morning: boolean, dm: boolean, chat: boolean): Promise<PushResult> {
  const { supa } = await requireStaff();
  const { error } = await supa.rpc('set_push_kinds', {
    p_endpoint: String(endpoint).slice(0, 1000), p_lead: lead === true, p_match: match === true, p_morning: morning === true,
    p_dm: dm === true, p_chat: chat === true,
  });
  if (error) return { ok: false, error: friendlyError(error.message) };
  revalidatePath(CRM_ACCOUNT);
  return { ok: true };
}

/** Vypne upozornenia na tomto zariadení. */
export async function removePushSubscription(endpoint: string): Promise<PushResult> {
  const { supa } = await requireStaff();
  const { error } = await supa.rpc('delete_push_subscription', { p_endpoint: String(endpoint).slice(0, 1000) });
  if (error) return { ok: false, error: friendlyError(error.message) };
  revalidatePath(CRM_ACCOUNT);
  return { ok: true };
}

/** Skúšobné upozornenie len prihlásenému (všetkým jeho zariadeniam). */
export async function sendTestPush(): Promise<PushResult> {
  const { me } = await requireStaff();
  const sent = await pushTo('lead', { staffIds: [me.id] }, TEST_PUSH, true);
  return sent > 0 ? { ok: true } : { ok: false, error: 'Skúšobné upozornenie sa nepodarilo odoslať. Zapnite upozornenia na tomto zariadení a skúste znova.' };
}

/** Admin uloží (alebo zmaže) odkaz na priečinok makléra vo firemnom Google Disku. */
export async function setDriveFolder(data: FormData): Promise<void> {
  const { supa } = await requireStaff('admin');
  const id = text(data, 'id');
  const raw = text(data, 'url');
  const url = raw ? normalizeDriveFolderUrl(raw) : null;
  if (!UUID.test(id) || (raw && !url)) redirect(back('/crm/disk/', { chyba: 'Vložte odkaz na priečinok z Google Disku (drive.google.com/drive/folders/…).' }));
  const { error } = await supa.from('staff').update({ drive_folder_url: url }).eq('id', id);
  if (error) redirect(back('/crm/disk/', { chyba: friendlyError(error.message) }));
  revalidatePath('/crm/disk/');
  redirect(back('/crm/disk/', { ok: url ? 'Odkaz na priečinok je uložený.' : 'Odkaz na priečinok je odstránený.' }));
}
/** Odber kalendára (0055): zapnúť, vymeniť adresu alebo vypnúť. Adresu ukazuje len Môj účet. */
async function calendarFeedAction(fn: 'enable_calendar_feed' | 'rotate_calendar_feed' | 'disable_calendar_feed', ok: string): Promise<void> {
  const supa = await crmClient();
  const { error } = await supa.rpc(fn);
  if (error) redirect(`${back('/crm/ucet/', { chyba: friendlyError(error.message) })}#kalendar`);
  redirect(`${back('/crm/ucet/', { ok })}#kalendar`);
}
export async function enableCalendarFeed(): Promise<void> { await calendarFeedAction('enable_calendar_feed', 'Odber kalendára je zapnutý.'); }
export async function rotateCalendarFeed(): Promise<void> { await calendarFeedAction('rotate_calendar_feed', 'Adresa je vymenená. Stará už nefunguje, v kalendári pridajte novú.'); }
export async function disableCalendarFeed(): Promise<void> { await calendarFeedAction('disable_calendar_feed', 'Odber kalendára je vypnutý, adresa prestala fungovať.'); }

/** Google kalendár (0070): ručná synchronizácia a odpojenie. Prepojenie začína na /api/google/start/. */
const googleBack = (data: FormData | undefined): { path: string; hash: string } => (data && String(data.get('spat') ?? '') === 'kalendar' ? { path: '/crm/kalendar/', hash: '' } : { path: '/crm/ucet/', hash: '#google' });

export async function syncGoogleNow(data?: FormData): Promise<void> {
  const { path, hash } = googleBack(data);
  const { me } = await requireStaff('broker', 'admin');
  const { serviceClient, syncStaff } = await import('@/lib/crm/google-sync');
  const db = serviceClient();
  if (!db) redirect(`${back(path, { chyba: GENERIC })}${hash}`);
  const r = await syncStaff(db, me.id);
  redirect(`${back(path, r.error ? { chyba: r.error } : { ok: `Google kalendár je aktuálny (nové ${r.created}, zmenené ${r.updated}, zmazané ${r.removed}).` })}${hash}`);
}

export async function disconnectGoogle(data?: FormData): Promise<void> {
  const { path, hash } = googleBack(data);
  const { supa, me } = await requireStaff('broker', 'admin');
  const [{ serviceClient }, { openSecret }, { revokeToken }] = await Promise.all([import('@/lib/crm/google-sync'), import('@/lib/crm/secret-box'), import('@/lib/crm/google-calendar')]);
  const db = serviceClient();
  if (db) {
    const { data } = await db.from('google_calendar_links').select('enc_token').eq('staff_id', me.id).maybeSingle();
    if (data) { try { await revokeToken(openSecret(data.enc_token as string, me.id)); } catch { /* token sa nedá prečítať, prepojenie sa aj tak zruší */ } }
  }
  const { error } = await supa.rpc('disconnect_google_calendar');
  if (error) redirect(`${back(path, { chyba: friendlyError(error.message) })}${hash}`);
  redirect(`${back(path, { ok: 'Google kalendár je odpojený. Udalosti, ktoré už v ňom sú, môžete zmazať sami.' })}${hash}`);
}

export interface IssueState { ok?: string; error?: string }

/** Hlásenie problému (report_issue, 0072): uloží sa v CRM, adminom príde upozornenie, e-mail a voliteľne Discord. */
export async function reportIssue(_prev: IssueState, data: FormData): Promise<IssueState> {
  const message = text(data, 'message');
  const problem = issueMessageProblem(message);
  if (problem) return { error: problem };
  const { supa, me } = await requireStaff();
  const page = cleanIssuePage(text(data, 'page'));
  const { error } = await supa.rpc('report_issue', { p_page: page, p_message: message });
  if (error) return { error: friendlyError(error.message) };
  await notifyIssue({ who: me.fullName, role: ROLE_LABEL[me.role], page, message });
  return { ok: 'Ďakujeme, hlásenie sme dostali.' };
}

/** Admin označí pád (error_logs, 0080) ako vyriešený alebo ho vráti späť. */
export async function resolveError(data: FormData): Promise<void> {
  const id = text(data, 'id');
  if (!UUID.test(id)) redirect(back('/crm/hlasenia/', { chyba: GENERIC }));
  const { supa } = await requireStaff('admin');
  const { error } = await supa.rpc('resolve_error', { p_id: id, p_resolved: text(data, 'resolved') === '1' });
  if (error) redirect(back('/crm/hlasenia/', { chyba: friendlyError(error.message) }));
  revalidatePath('/crm/hlasenia/');
  redirect('/crm/hlasenia/');
}

/** Admin označí hlásenie ako vyriešené alebo ho vráti späť (resolve_issue, 0072). */
export async function resolveIssue(data: FormData): Promise<void> {
  const id = text(data, 'id');
  if (!UUID.test(id)) redirect(back('/crm/hlasenia/', { chyba: GENERIC }));
  const { supa } = await requireStaff('admin');
  const { error } = await supa.rpc('resolve_issue', { p_id: id, p_resolved: text(data, 'resolved') === '1' });
  if (error) redirect(back('/crm/hlasenia/', { chyba: friendlyError(error.message) }));
  revalidatePath('/crm/hlasenia/');
  redirect('/crm/hlasenia/');
}
