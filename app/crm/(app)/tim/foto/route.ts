import { requireStaff } from '@/lib/crm/session';
import { friendlyError } from '@/lib/crm/errors';
import { isSameOrigin } from '@/lib/crm/same-origin';
import { removePrivateFile, uploadPrivateFile } from '@/lib/crm/service';
import { detectFileType } from '@/lib/crm/legal';
import { STAFF_PHOTO_BUCKET, STAFF_PHOTO_MAX_BYTES } from '@/lib/crm/profile';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const reply = (status: number, body: Record<string, unknown>) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

/** Nahratie fotky používateľa (už zmenšenej v prehliadači). Svoju fotku môže nahrať každý, cudziu admin. Oprávnenie overí databáza. */
export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) return reply(403, { error: 'Neplatná požiadavka.' });
  const { supa, me } = await requireStaff();
  const form = await request.formData().catch(() => null);
  const target = String(form?.get('id') ?? me.id).toLowerCase();
  if (!UUID.test(target)) return reply(400, { error: 'Neplatný používateľ.' });
  const file = form?.get('photo');
  if (!(file instanceof File) || file.size === 0 || file.size > STAFF_PHOTO_MAX_BYTES) return reply(400, { error: 'Fotka môže mať najviac 2 MB.' });
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (detectFileType(bytes)?.ext !== 'jpg') return reply(400, { error: 'Fotku sa nepodarilo použiť. Skúste JPG alebo PNG.' });

  const path = `${target}/${crypto.randomUUID()}.jpg`;
  if (!(await uploadPrivateFile(STAFF_PHOTO_BUCKET, path, bytes, 'image/jpeg'))) return reply(502, { error: 'Fotku sa nepodarilo uložiť. Skúste to znova.' });
  const { error } = await supa.rpc('set_staff_photo', { p_staff: target, p_path: path });
  if (error) {
    await removePrivateFile(STAFF_PHOTO_BUCKET, path);
    return reply(409, { error: friendlyError(error.message) });
  }
  return reply(200, { ok: true });
}
