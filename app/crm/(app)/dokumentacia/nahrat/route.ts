import { requireStaff } from '@/lib/crm/session';
import { friendlyError } from '@/lib/crm/errors';
import { removePrivateFile, uploadPrivateFile } from '@/lib/crm/service';
import { BROKER_KINDS, LAWYER_KINDS, MANDATE_FILE_BUCKET, MAX_FILE_BYTES, detectFileType, isFileKind, mandateFilePath } from '@/lib/crm/legal';
import { cleanFileName } from '@/lib/crm/broker-invoice';
import { safeBack } from '@/lib/crm/legal-paths';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Nahratie dokumentu k náboru (maklér, admin) alebo návrhu zmluvy (právnik). Server skontroluje rolu, veľkosť a obsah súboru,
 * uloží ho do súkromného bucketu a zapíše záznam cez register_mandate_file (0029), ktorá znovu overí nábor, rolu a tvar cesty.
 * Ak zápis zlyhá, súbor sa zmaže. Požiadavka musí prísť zo stránky CRM (kontrola Origin).
 */
export async function POST(request: Request): Promise<Response> {
  const origin = request.headers.get('origin');
  if (!origin || new URL(origin).host !== new URL(request.url).host) return new Response('Neplatná požiadavka.', { status: 403 });
  const { supa, me } = await requireStaff('broker', 'admin', 'lawyer');

  const form = await request.formData().catch(() => null);
  const target = safeBack(form?.get('back'), '/crm/');
  const done = (params: Record<string, string>) =>
    new Response(null, { status: 303, headers: { location: `${target}?${new URLSearchParams(params).toString()}#dokumentacia`, 'cache-control': 'no-store' } });
  if (!form) return done({ chyba: 'Súbor sa nepodarilo nahrať.' });

  const mandate = String(form.get('mandate') ?? '');
  const kind = String(form.get('kind') ?? '');
  if (!UUID.test(mandate) || !isFileKind(kind)) return done({ chyba: friendlyError('') });
  const allowed = me.role === 'lawyer' ? LAWYER_KINDS : BROKER_KINDS;
  if (!allowed.includes(kind)) return done({ chyba: 'Tento druh dokumentu tu nahrať nemôžete.' });
  const note = String(form.get('note') ?? '').trim() || null;
  if (note && note.length > 300) return done({ chyba: 'Poznámka je príliš dlhá.' });

  const file = form.get('file');
  if (!(file instanceof File) || file.size === 0) return done({ chyba: 'Vyberte súbor.' });
  if (file.size > MAX_FILE_BYTES) return done({ chyba: 'Súbor je väčší ako 4 MB.' });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = detectFileType(bytes);
  if (!type) return done({ chyba: 'Nahrať sa dá len PDF, Word (.docx), JPG alebo PNG.' });

  const path = mandateFilePath(mandate, crypto.randomUUID(), type.ext);
  if (!(await uploadPrivateFile(MANDATE_FILE_BUCKET, path, bytes, type.mime))) return done({ chyba: 'Súbor sa nepodarilo uložiť. Skúste to znova.' });
  const { error } = await supa.rpc('register_mandate_file', {
    p_mandate: mandate, p_kind: kind, p_path: path, p_name: cleanFileName(file.name) || `dokument.${type.ext}`,
    p_mime: type.mime, p_size: bytes.length, p_note: note,
  });
  if (error) {
    await removePrivateFile(MANDATE_FILE_BUCKET, path);
    return done({ chyba: friendlyError(error.message) });
  }
  return done({ ok: 'Dokument je nahratý.' });
}
