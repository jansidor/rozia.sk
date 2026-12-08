import { requireStaff } from '@/lib/crm/session';
import { templateSignedUrl } from '@/lib/crm/service';
import { BROKER_INVOICE_BUCKET } from '@/lib/crm/broker-invoice';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Stiahnutie nahratej faktúry makléra: najprv sa riadok načíta v mene používateľa (RLS: maklér svoje, admin a Financie všetky), potom krátky podpísaný odkaz. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  if (!UUID.test(id)) return new Response('Neexistuje.', { status: 404 });
  const { supa } = await requireStaff('broker', 'admin', 'finance');
  const { data } = await supa.from('broker_invoices').select('storage_path, number').eq('id', id).maybeSingle();
  if (!data) return new Response('Neexistuje.', { status: 404 });
  const name = `faktura-${String(data.number).replace(/[^A-Za-z0-9._-]/g, '_')}.pdf`;
  const url = await templateSignedUrl(String(data.storage_path), BROKER_INVOICE_BUCKET, 60, name);
  if (!url) return new Response('Súbor sa nepodarilo otvoriť.', { status: 502, headers: { 'cache-control': 'no-store' } });
  return new Response(null, { status: 302, headers: { location: url, 'cache-control': 'no-store' } });
}
