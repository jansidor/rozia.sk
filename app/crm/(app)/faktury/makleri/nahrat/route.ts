import { requireStaff } from '@/lib/crm/session';
import { friendlyError } from '@/lib/crm/errors';
import { removePrivateFile, uploadPrivateFile } from '@/lib/crm/service';
import { BROKER_INVOICE_BUCKET, MAX_PDF_BYTES, cleanFileName, isPdf, parseUploadForm, storagePath } from '@/lib/crm/broker-invoice';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE = '/crm/faktury/makleri/';
const done = (params: Record<string, string>) =>
  new Response(null, { status: 303, headers: { location: `${PAGE}?${new URLSearchParams(params).toString()}`, 'cache-control': 'no-store' } });

/**
 * Maklér nahrá PDF vlastnej faktúry k obchodu. Server zapíše súbor do súkromného bucketu a potom záznam cez register_broker_invoice (0023),
 * ktorá znovu overí vlastníka obchodu a tvar cesty. Ak zápis zlyhá, súbor sa zmaže. Požiadavka musí prísť zo stránky CRM (kontrola Origin).
 */
export async function POST(request: Request): Promise<Response> {
  const origin = request.headers.get('origin');
  if (!origin || new URL(origin).host !== new URL(request.url).host) return new Response('Neplatná požiadavka.', { status: 403 });
  const { supa, me } = await requireStaff('broker');

  const form = await request.formData().catch(() => null);
  if (!form) return done({ chyba: 'Faktúru sa nepodarilo nahrať.' });
  const mandate = String(form.get('mandate') ?? '');
  if (!UUID.test(mandate)) return done({ chyba: friendlyError('') });
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bratislava' }).format(new Date());
  const fields = parseUploadForm((k) => String(form.get(k) ?? ''), today);
  if (!fields.ok) return done({ chyba: fields.error });

  const file = form.get('file');
  if (!(file instanceof File) || file.size === 0) return done({ chyba: 'Vyberte PDF súbor faktúry.' });
  if (file.size > MAX_PDF_BYTES) return done({ chyba: 'Súbor je väčší ako 4 MB.' });
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isPdf(bytes)) return done({ chyba: 'Nahrať sa dá len PDF.' });

  const path = storagePath(me.id, mandate, crypto.randomUUID());
  if (!(await uploadPrivateFile(BROKER_INVOICE_BUCKET, path, bytes, 'application/pdf'))) return done({ chyba: 'Súbor sa nepodarilo uložiť. Skúste to znova.' });
  const { error } = await supa.rpc('register_broker_invoice', {
    p_mandate: mandate, p_number: fields.number, p_issue_date: fields.issueDate, p_amount: fields.amount,
    p_path: path, p_name: cleanFileName(file.name), p_note: fields.note,
  });
  if (error) {
    await removePrivateFile(BROKER_INVOICE_BUCKET, path);
    return done({ chyba: friendlyError(error.message) });
  }
  return done({ ok: 'Faktúra je nahratá a čaká na kontrolu.' });
}
