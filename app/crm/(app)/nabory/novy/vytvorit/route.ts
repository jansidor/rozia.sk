import { crmClient, requireStaff } from '@/lib/crm/session';
import { friendlyError } from '@/lib/crm/errors';
import { parseNewMandate } from '@/lib/crm/mandate';
import { parseStoredLv, parseStoredOwners } from '@/lib/crm/lv-stored';
import { isSameOrigin } from '@/lib/crm/same-origin';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NEW = '/crm/nabory/novy/';
const GENERIC = 'Nábor sa nepodarilo vytvoriť. Skúste to znova.';
const COOKIE_PATH = '/crm/nabory/novy/vytvorit/';

const text = (data: FormData, key: string) => String(data.get(key) ?? '').trim();
const numberOrNull = (raw: string, min: number, max: number): number | null | 'bad' => {
  if (raw === '') return null;
  const n = Number(raw.replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) && n >= min && n <= max ? n : 'bad';
};
const see = (path: string, params: Record<string, string>, cookie?: string) => {
  const headers = new Headers({ location: `${path}?${new URLSearchParams(params).toString()}`, 'cache-control': 'no-store' });
  if (cookie) headers.append('set-cookie', cookie);
  return new Response(null, { status: 303, headers });
};
const okMessage = (lvOk: boolean) =>
  lvOk
    ? 'Nábor je vytvorený a dokumenty sú priradené podľa typu. Vyplňte pracovný list.'
    : 'Nábor je vytvorený, ale údaje z LV sa neuložili celé. Doplňte ich v detaile náboru.';

/**
 * Nový nábor bežným POST-om formulára (nie server action), rovnako ako uloženie pracovného listu: adresa je stabilná,
 * takže vytvorenie prežije aj nové nasadenie počas vypĺňania (inak „Failed to find Server Action“ a tlačidlo nerobí nič).
 * Opakované odoslanie (dvojklik, späť v prehliadači) s rovnakým `token` nevytvorí druhý nábor: presmeruje na už vytvorený.
 */
export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) return see(NEW, { chyba: GENERIC });
  const data = await request.formData().catch(() => null);
  if (!data) return see(NEW, { chyba: 'Formulár sa nepodarilo prečítať. Skúste znova.' });

  const token = text(data, 'token');
  const cookieName = UUID.test(token) ? `rz_nabor_${token}` : null;
  if (cookieName) {
    const done = request.headers.get('cookie')?.split(/;\s*/).find((c) => c.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1);
    if (done && UUID.test(done)) return see(`/crm/nabory/${done}/pracovny-list/`, { ok: 'Nábor už je vytvorený. Vyplňte pracovný list.' });
  }

  const parsed = parseNewMandate((k) => text(data, k));
  const source = text(data, 'source');
  const keep = { typ: text(data, 'property_type'), transakcia: text(data, 'transaction'), rezim: source === 'lv' ? 'lv' : source === 'hlas' ? 'hlas' : 'rucne' };
  if ('error' in parsed) return see(NEW, { ...keep, chyba: parsed.error });
  const { input } = parsed;

  await requireStaff('broker', 'admin');
  const supa = await crmClient();
  const { data: mandateId, error } = await supa.rpc('create_mandate_manual', {
    p_property_type: input.propertyType, p_transaction: input.transaction, p_full_name: input.fullName,
    p_phone: input.phone || null, p_email: input.email || null, p_address: input.address || null,
  });
  if (error || typeof mandateId !== 'string') return see(NEW, { ...keep, chyba: friendlyError(error?.message) });

  // Nábor z LV alebo z hlasu: doplní kataster, zhrnutie a popis nehnuteľnosti. Tri nezávislé zápisy bežia naraz; chyba tu nábor nezruší.
  let lvOk = true;
  if (source === 'lv' || source === 'hlas') {
    const area = numberOrNull(text(data, 'area_m2'), 0.01, 999_999);
    const note = text(data, 'lv_note').slice(0, 2000);
    const stored = parseStoredLv(text(data, 'lv_data'));
    // Vlastníci z LV (meno, adresa, dátum narodenia) sa ukladajú len so súhlasom klienta, ktorý maklér potvrdil vo formulári.
    const owners = text(data, 'owners_consent') === '1' ? parseStoredOwners(text(data, 'owners_data')) : null;
    const [e1, e2, e3, e4] = await Promise.all([
      supa.from('mandates').update({
        lv_no: text(data, 'lv_no').slice(0, 60) || null,
        parcel_no: text(data, 'parcel_no').slice(0, 60) || null,
        area_m2: area === 'bad' ? null : area,
        updated_at: new Date().toISOString(),
      }).eq('id', mandateId).then((r) => r.error),
      note
        ? supa.auth.getUser().then(({ data: auth }) => (auth.user ? supa.from('mandate_notes').insert({ mandate_id: mandateId, author: auth.user.id, body: note }).then((r) => r.error) : null))
        : Promise.resolve(null),
      stored ? supa.rpc('save_mandate_lv', { p_mandate: mandateId, p_data: stored }).then((r) => r.error) : Promise.resolve(null),
      owners ? supa.rpc('save_mandate_owners', { p_mandate: mandateId, p_owners: owners, p_consent: true }).then((r) => r.error) : Promise.resolve(null),
    ]);
    lvOk = !e1 && !e2 && !e3 && !e4 && area !== 'bad';
  }
  const cookie = cookieName ? `${cookieName}=${mandateId}; Path=${COOKIE_PATH}; Max-Age=900; HttpOnly; SameSite=Lax${process.env.NODE_ENV === 'production' ? '; Secure' : ''}` : undefined;
  return see(`/crm/nabory/${mandateId}/pracovny-list/`, { ok: okMessage(lvOk) }, cookie);
}
