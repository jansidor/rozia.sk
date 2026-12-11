import { requireStaff } from '@/lib/crm/session';
import { templateSignedUrl } from '@/lib/crm/service';
import { MANDATE_FILE_BUCKET } from '@/lib/crm/legal';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Stiahnutie dokumentu: open_mandate_file (0029) overí prístup (maklér vlastného náboru, admin, právnik s žiadosťou), zapíše audit a vráti cestu; potom krátky podpísaný odkaz. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  if (!UUID.test(id)) return new Response('Neexistuje.', { status: 404 });
  const { supa } = await requireStaff('broker', 'admin', 'lawyer');
  const { data, error } = await supa.rpc('open_mandate_file', { p_id: id });
  const row = (Array.isArray(data) ? data[0] : data) as { storage_path: string; original_name: string } | null;
  if (error || !row) return new Response('Neexistuje.', { status: 404 });
  const name = row.original_name.replace(/[^A-Za-z0-9._ -]/g, '_').slice(0, 120) || 'dokument';
  const url = await templateSignedUrl(row.storage_path, MANDATE_FILE_BUCKET, 60, name);
  if (!url) return new Response('Súbor sa nepodarilo otvoriť.', { status: 502, headers: { 'cache-control': 'no-store' } });
  return new Response(null, { status: 302, headers: { location: url, 'cache-control': 'no-store' } });
}
