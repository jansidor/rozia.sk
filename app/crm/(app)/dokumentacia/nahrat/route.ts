import { requireStaff } from '@/lib/crm/session';
import { isSameOrigin } from '@/lib/crm/same-origin';
import { friendlyError } from '@/lib/crm/errors';
import { downloadPrivateFile, removePrivateFile, uploadPrivateFile } from '@/lib/crm/service';
import { keyRing, sealFile, type KeyRing, type SealMeta } from '@/lib/crm/file-crypto';
import { BROKER_KINDS, LAWYER_KINDS, MANDATE_FILE_BUCKET, MAX_FILE_BYTES, MAX_FORM_FILE_BYTES, detectFileType, isFileKind, mandateFilePath } from '@/lib/crm/legal';
import { cleanFileName } from '@/lib/crm/broker-invoice';
import { parseStoredLv, parseStoredOwners } from '@/lib/crm/lv-stored';
import { safeBack } from '@/lib/crm/legal-paths';
import { shrinkJpeg } from '@/lib/crm/shrink-image';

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

  let ring: KeyRing;
  try { ring = keyRing(); } catch { return done({ chyba: 'Šifrovanie dokumentov je nesprávne nastavené, súbor sa neuložil. Kontaktujte správcu.' }); }

  // Dva spôsoby: súbor už leží v úložisku (nahral ho prehliadač cez odkaz z /priprava/, do 20 MB; pri zapnutom šifrovaní v tmp/) alebo
  // príde vo formulári (do 4 MB, právnik a záloha). Pri zapnutom šifrovaní sa do úložiska ukladá len zašifrovaný súbor.
  const stored = String(form.get('path') ?? '');
  let bytes: Uint8Array;
  let type: ReturnType<typeof detectFileType>;
  let path: string; // cesta, pod ktorou sa súbor eviduje
  let fileName: string;
  let source: string | null = null; // dočasný alebo nahradený objekt, ktorý sa nakoniec zmaže
  if (stored) {
    if (me.role === 'lawyer') return done({ chyba: 'Právnik nahráva súbor cez formulár.' });
    if (!new RegExp(`^(tmp/)?${mandate}/[0-9a-f-]{36}\\.(pdf|docx|jpg|png)$`).test(stored)) return done({ chyba: friendlyError('') });
    // Objekt v úložisku (servisný kľúč) sa smie čítať a mazať, len ak používateľ sám vidí tento nábor (RLS). Inak by cestu cudzieho súboru stačilo poznať.
    const { data: visible } = await supa.from('mandates').select('id').eq('id', mandate).maybeSingle();
    if (!visible) return done({ chyba: friendlyError('') });
    fileName = String(form.get('name') ?? '');
    const data = await downloadPrivateFile(MANDATE_FILE_BUCKET, stored);
    if (!data) return done({ chyba: 'Súbor sa v úložisku nenašiel. Nahrajte ho znova.' });
    bytes = data;
    if (bytes.length === 0 || bytes.length > MAX_FILE_BYTES) { await removePrivateFile(MANDATE_FILE_BUCKET, stored); return done({ chyba: 'Súbor je väčší ako 20 MB.' }); }
    type = detectFileType(bytes);
    if (!type || !stored.endsWith(`.${type.ext}`)) { await removePrivateFile(MANDATE_FILE_BUCKET, stored); return done({ chyba: 'Nahrať sa dá len PDF, Word (.docx), JPG alebo PNG.' }); }
    if (stored.startsWith('tmp/')) { path = stored.slice(4); source = stored; }
    else if (ring.current) { path = mandateFilePath(mandate, crypto.randomUUID(), type.ext); source = stored; } // šifrovanie sa zaplo po príprave: zašifrujeme pod novú cestu
    else path = stored;
  } else {
    const file = form.get('file');
    if (!(file instanceof File) || file.size === 0) return done({ chyba: 'Vyberte súbor.' });
    if (file.size > MAX_FORM_FILE_BYTES) return done({ chyba: 'Súbor je väčší ako 4 MB.' });
    bytes = new Uint8Array(await file.arrayBuffer());
    type = detectFileType(bytes);
    if (!type) return done({ chyba: 'Nahrať sa dá len PDF, Word (.docx), JPG alebo PNG.' });
    path = mandateFilePath(mandate, crypto.randomUUID(), type.ext);
    fileName = file.name;
  }

  // Fotka dokladu z mobilu sa pred uložením zmenší (šetrí úložisko); súbor, ktorý už leží na konečnej ceste (bez šifrovania), sa nemení.
  if (type.ext === 'jpg' && path !== stored) bytes = await shrinkJpeg(bytes);

  let meta: SealMeta | null = null;
  try {
    // Uloženie pod konečnú cestu: zašifrované (ak je zapnuté šifrovanie), inak nezmenené. Súbor, ktorý už leží na konečnej ceste, sa nenahráva znova.
    if (path !== stored) {
      let body: Uint8Array = bytes;
      let contentType = type.mime;
      if (ring.current) {
        const sealed = sealFile(bytes, path, ring);
        body = sealed.cipher; meta = sealed.meta; contentType = 'application/octet-stream';
      }
      if (!(await uploadPrivateFile(MANDATE_FILE_BUCKET, path, body, contentType))) return done({ chyba: 'Súbor sa nepodarilo uložiť. Skúste to znova.' });
    }
    const { error } = await supa.rpc('register_mandate_file', {
      p_mandate: mandate, p_kind: kind, p_path: path, p_name: cleanFileName(fileName) || `dokument.${type.ext}`,
      p_mime: type.mime, p_size: bytes.length, p_note: note,
      p_enc_key_id: meta?.keyId ?? null, p_enc_dek: meta?.wrappedDek ?? null, p_enc_iv: meta?.iv ?? null,
    });
    if (error) {
      // Súbor zmažeme len ak k nemu nepatrí záznam (opakované potvrdenie rovnakej cesty nesmie zmazať už uložený dokument).
      const { data: known } = await supa.from('mandate_files').select('id').eq('storage_path', path).maybeSingle();
      if (!known) await removePrivateFile(MANDATE_FILE_BUCKET, path);
      return done({ chyba: friendlyError(error.message) });
    }
  } catch {
    return done({ chyba: 'Súbor sa nepodarilo uložiť. Skúste to znova.' });
  } finally {
    // Dočasná nezašifrovaná kópia sa zmaže vždy, aj po chybe (po páde procesu ju vyčistí denná údržba).
    if (source) await removePrivateFile(MANDATE_FILE_BUCKET, source).catch(() => undefined);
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
