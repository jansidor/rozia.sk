import { requireStaff } from '@/lib/crm/session';
import { downloadPrivateFile, templateSignedUrl } from '@/lib/crm/service';
import { FileKeyError, keyRing, openFile } from '@/lib/crm/file-crypto';
import { MANDATE_FILE_BUCKET } from '@/lib/crm/legal';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_STORE = { 'cache-control': 'no-store' };
const text = (message: string, status: number) => new Response(message, { status, headers: { 'content-type': 'text/plain; charset=utf-8', ...NO_STORE } });

interface Row { storage_path: string; original_name: string; mime: string; enc_key_id: string | null; enc_wrapped_dek: string | null; enc_iv: string | null }

/** Telo odpovede po kúskoch: dešifrovaný súbor sa najprv celý overí (značka GCM), až potom sa začne posielať. */
function streamOf(bytes: Uint8Array): ReadableStream<Uint8Array> {
  const CHUNK = 64 * 1024;
  let offset = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset >= bytes.length) return controller.close();
      controller.enqueue(bytes.subarray(offset, offset + CHUNK));
      offset += CHUNK;
    },
  });
}

/**
 * Stiahnutie dokumentu: open_mandate_file (0029, 0062) overí prístup (maklér vlastného náboru, admin, právnik s žiadosťou; podklady
 * k odmene právnik nie), zapíše audit a vráti cestu a údaje o šifrovaní. Nezašifrovaný (starý) súbor ide krátkym podpísaným odkazom,
 * zašifrovaný server dešifruje a pošle sám (odkaz na šifrovaný objekt by dal len nečitateľné bajty).
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  if (!UUID.test(id)) return new Response('Neexistuje.', { status: 404 });
  const { supa } = await requireStaff('broker', 'admin', 'lawyer');
  const { data, error } = await supa.rpc('open_mandate_file', { p_id: id });
  const row = (Array.isArray(data) ? data[0] : data) as Row | null;
  if (error || !row) return new Response('Neexistuje.', { status: 404 });
  const name = row.original_name.replace(/[^A-Za-z0-9._ -]/g, '_').slice(0, 120) || 'dokument';

  if (!row.enc_key_id || !row.enc_wrapped_dek || !row.enc_iv) {
    const url = await templateSignedUrl(row.storage_path, MANDATE_FILE_BUCKET, 60, name);
    if (!url) return text('Súbor sa nepodarilo otvoriť.', 502);
    return new Response(null, { status: 302, headers: { location: url, ...NO_STORE } });
  }

  let plain: Uint8Array;
  try {
    const cipher = await downloadPrivateFile(MANDATE_FILE_BUCKET, row.storage_path);
    if (!cipher) return text('Súbor sa nepodarilo otvoriť.', 502);
    plain = openFile(cipher, { keyId: row.enc_key_id, wrappedDek: row.enc_wrapped_dek, iv: row.enc_iv }, row.storage_path, keyRing());
  } catch (e) {
    // Jasná chyba: chýba kľúč alebo je súbor poškodený (správu bez citlivých údajov pozná len správca).
    return text(e instanceof FileKeyError ? `Dokument sa nedá dešifrovať. ${e.message} Kontaktujte správcu.` : 'Súbor sa nepodarilo otvoriť.', 503);
  }
  return new Response(streamOf(plain), {
    headers: {
      'content-type': row.mime, 'content-length': String(plain.length),
      'content-disposition': `attachment; filename="${name}"`, 'x-content-type-options': 'nosniff', ...NO_STORE,
    },
  });
}
