import { requireStaff } from '@/lib/crm/session';
import { isSameOrigin } from '@/lib/crm/same-origin';
import { friendlyError } from '@/lib/crm/errors';
import { downloadPrivateFile, removePrivateFile, uploadPrivateFile } from '@/lib/crm/service';
import { BROKER_KINDS, LAWYER_KINDS, MANDATE_FILE_BUCKET, MAX_FILE_BYTES, MAX_FORM_FILE_BYTES, detectFileType, isFileKind, mandateFilePath } from '@/lib/crm/legal';
import { cleanFileName } from '@/lib/crm/broker-invoice';
import { parseStoredLv, parseStoredOwners } from '@/lib/crm/lv';
import { safeBack } from '@/lib/crm/legal-paths';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Nahratie dokumentu k náboru (maklér, admin) alebo návrhu zmluvy (právnik). Server skontroluje rolu, veľkosť a obsah súboru,
 * uloží ho do súkromného bucketu a zapíše záznam cez register_mandate_file (0029), ktorá znovu overí nábor, rolu a tvar cesty.
 * Ak zápis zlyhá, súbor sa zmaže. Požiadavka musí prísť zo stránky CRM (kontrola Origin).
 */
export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) return new Response('Neplatná požiadavka.', { status: 403 });
  const { supa, me } = await requireStaff('broker', 'admin', 'lawyer');

  const form = await request.formData().catch(() => null);
  const target = safeBack(form?.get('back'), '/crm/');
  const done = (params: Record<string, string>) =>
    new Response(null, { status: 303, headers: { location: `${target}${target.includes('?') ? '&' : '?'}${new URLSearchParams(params).toString()}#dokumentacia`, 'cache-control': 'no-store' } });
  if (!form) return done({ chyba: 'Súbor sa nepodarilo nahrať.' });

  const mandate = String(form.get('mandate') ?? '');
  const kind = String(form.get('kind') ?? '');
  if (!UUID.test(mandate) || !isFileKind(kind)) return done({ chyba: friendlyError('') });
  const allowed = me.role === 'lawyer' ? LAWYER_KINDS : BROKER_KINDS;
  if (!allowed.includes(kind)) return done({ chyba: 'Tento druh dokumentu tu nahrať nemôžete.' });
  const note = String(form.get('note') ?? '').trim() || null;
  if (note && note.length > 300) return done({ chyba: 'Poznámka je príliš dlhá.' });

  // Dva spôsoby: súbor už leží v úložisku (nahral ho prehliadač cez odkaz z /priprava/, do 20 MB) alebo príde vo formulári (do 4 MB, právnik).
  const stored = String(form.get('path') ?? '');
  let bytes: Uint8Array;
  let type: ReturnType<typeof detectFileType>;
  let path: string;
  let fileName: string;
  if (stored) {
    if (me.role === 'lawyer') return done({ chyba: 'Právnik nahráva súbor cez formulár.' });
    if (!new RegExp(`^${mandate}/[0-9a-f-]{36}\\.(pdf|docx|jpg|png)$`).test(stored)) return done({ chyba: friendlyError('') });
    path = stored;
    fileName = String(form.get('name') ?? '');
    const data = await downloadPrivateFile(MANDATE_FILE_BUCKET, path);
    if (!data) return done({ chyba: 'Súbor sa v úložisku nenašiel. Nahrajte ho znova.' });
    bytes = data;
    const reject = async (chyba: string) => { await removePrivateFile(MANDATE_FILE_BUCKET, path); return done({ chyba }); };
    if (bytes.length === 0 || bytes.length > MAX_FILE_BYTES) return reject('Súbor je väčší ako 20 MB.');
    type = detectFileType(bytes);
    if (!type || !path.endsWith(`.${type.ext}`)) return reject('Nahrať sa dá len PDF, Word (.docx), JPG alebo PNG.');
  } else {
    const file = form.get('file');
    if (!(file instanceof File) || file.size === 0) return done({ chyba: 'Vyberte súbor.' });
    if (file.size > MAX_FORM_FILE_BYTES) return done({ chyba: 'Súbor je väčší ako 4 MB.' });
    bytes = new Uint8Array(await file.arrayBuffer());
    type = detectFileType(bytes);
    if (!type) return done({ chyba: 'Nahrať sa dá len PDF, Word (.docx), JPG alebo PNG.' });
    path = mandateFilePath(mandate, crypto.randomUUID(), type.ext);
    fileName = file.name;
    if (!(await uploadPrivateFile(MANDATE_FILE_BUCKET, path, bytes, type.mime))) return done({ chyba: 'Súbor sa nepodarilo uložiť. Skúste to znova.' });
  }
  const { error } = await supa.rpc('register_mandate_file', {
    p_mandate: mandate, p_kind: kind, p_path: path, p_name: cleanFileName(fileName) || `dokument.${type.ext}`,
    p_mime: type.mime, p_size: bytes.length, p_note: note,
  });
  if (error) {
    // Súbor zmažeme len ak k nemu nepatrí záznam (opakované potvrdenie rovnakej cesty nesmie zmazať už uložený dokument).
    const { data: known } = await supa.from('mandate_files').select('id').eq('storage_path', path).maybeSingle();
    if (!known) await removePrivateFile(MANDATE_FILE_BUCKET, path);
    return done({ chyba: friendlyError(error.message) });
  }
  if (kind === 'lv' && me.role !== 'lawyer') {
    // LV prečítané v prehliadači makléra: údaje o nehnuteľnosti vždy, vlastníci len so súhlasom klienta (rodné číslo sa neposiela).
    const lv = parseStoredLv(String(form.get('lv_data') ?? ''));
    if (lv) {
      const { error: lvError } = await supa.rpc('save_mandate_lv', { p_mandate: mandate, p_data: lv });
      if (lvError) return done({ ok: 'Dokument je nahratý.', chyba: `Údaje z LV sa nepodarilo uložiť: ${friendlyError(lvError.message)}` });
      const owners = String(form.get('owners_consent') ?? '') === '1' ? parseStoredOwners(String(form.get('owners_data') ?? '')) : null;
      if (owners) {
        const { error: oError } = await supa.rpc('save_mandate_owners', { p_mandate: mandate, p_owners: owners, p_consent: true });
        if (oError) return done({ ok: 'Dokument je nahratý.', chyba: `Vlastníkov sa nepodarilo uložiť: ${friendlyError(oError.message)}` });
      }
      return done({ ok: owners ? 'LV nahraté a prečítané: údaje a vlastníci sú v zmluvách.' : 'LV nahraté a prečítané: údaje o nehnuteľnosti sú v zmluvách (vlastníci bez súhlasu neuložení).' });
    }
  }
  return done({ ok: 'Dokument je nahratý.' });
}
