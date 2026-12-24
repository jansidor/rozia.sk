import type { requireStaff } from '@/lib/crm/session';
import { givenNameFirst } from '@/lib/crm/lv';

type Supa = Awaited<ReturnType<typeof requireStaff>>['supa'];

export interface CoOwner { name: string; address: string | null; birthDate: string | null }

interface OwnerRow { position: number; full_name: string; address: string | null; birth_date: string | null; is_client: boolean }

/**
 * Vlastníci uložení k náboru (mandate_owners, migrácia 0033). Číta sa v mene používateľa, takže RLS pustí len makléra náboru a správcu.
 * `client` = vlastník, ktorý je zmluvnou stranou náboru (jeho údaje sú aj na klientovi), `others` = ostatní spoluvlastníci v poradí z LV.
 */
export async function loadMandateOwners(supa: Supa, mandateId: string): Promise<{ client: CoOwner | null; others: CoOwner[] }> {
  const { data } = await supa
    .from('mandate_owners')
    .select('position, full_name, address, birth_date, is_client')
    .eq('mandate_id', mandateId)
    .order('position');
  const rows = (data ?? []) as OwnerRow[];
  // Mená z LV sú uložené v poradí „Priezvisko Meno“, v zmluvách sa píše „Meno Priezvisko“.
  const map = (r: OwnerRow): CoOwner => ({ name: givenNameFirst(r.full_name), address: r.address, birthDate: r.birth_date });
  return { client: rows.find((r) => r.is_client) ? map(rows.find((r) => r.is_client)!) : null, others: rows.filter((r) => !r.is_client).map(map) };
}
