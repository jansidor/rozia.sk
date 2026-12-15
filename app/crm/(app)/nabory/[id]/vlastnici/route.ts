import { crmClient, requireStaff } from '@/lib/crm/session';
import { friendlyError } from '@/lib/crm/errors';
import { parseStoredLv, parseStoredOwners } from '@/lib/crm/lv';
import { isSameOrigin } from '@/lib/crm/same-origin';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (data: FormData, key: string) => String(data.get(key) ?? '').trim();

/**
 * Doplnenie vlastníkov z LV k už vytvorenému náboru (ak sa pri vytváraní neuložili): meno, adresa, dátum narodenia a podiel
 * sa uložia len so súhlasom klienta (save_mandate_owners), rodné číslo nikdy. Súbor LV sa číta len v prehliadači.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  const back = (key: 'ok' | 'chyba', msg: string) =>
    new Response(null, { status: 303, headers: { location: `/crm/nabory/${UUID.test(id) ? id : ''}/?krok=1&${key}=${encodeURIComponent(msg)}#obchod`, 'cache-control': 'no-store' } });
  if (!UUID.test(id) || !isSameOrigin(request)) return new Response(null, { status: 303, headers: { location: '/crm/nabory/' } });
  const data = await request.formData().catch(() => null);
  if (!data) return back('chyba', 'Formulár sa nepodarilo prečítať. Skúste znova.');
  if (text(data, 'owners_consent') !== '1') return back('chyba', 'Bez súhlasu klienta vlastníkov neuložíme.');
  const owners = parseStoredOwners(text(data, 'owners_data'));
  if (!owners) return back('chyba', 'Údaje vlastníkov sa nepodarilo overiť. Načítajte LV znova.');

  await requireStaff('broker', 'admin');
  const supa = await crmClient();
  const { error } = await supa.rpc('save_mandate_owners', { p_mandate: id, p_owners: owners, p_consent: true });
  if (error) return back('chyba', friendlyError(error.message));
  // Podiel klienta a počet vlastníkov (pre rezerváciu) sa doplnia k už uloženému opisu nehnuteľnosti z LV.
  const lv = parseStoredLv(text(data, 'lv_data'));
  if (lv) await supa.rpc('save_mandate_lv', { p_mandate: id, p_data: lv });
  return back('ok', `Uložených vlastníkov: ${owners.length}. Zmluvu a rezerváciu stiahnite znova.`);
}
