import { requireStaff } from '@/lib/crm/session';
import { friendlyError } from '@/lib/crm/errors';
import { isSameOrigin } from '@/lib/crm/same-origin';
import { removePrivateFile, uploadPrivateFile } from '@/lib/crm/service';
import { detectFileType } from '@/lib/crm/legal';
import { AD_BUCKET, MAX_PHOTO_BYTES, MAX_THUMB_BYTES, thumbPath } from '@/lib/crm/ads';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const reply = (status: number, body: Record<string, unknown>) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

async function jpeg(v: FormDataEntryValue | null, max: number): Promise<Uint8Array | null> {
  if (!(v instanceof File) || v.size === 0 || v.size > max) return null;
  const bytes = new Uint8Array(await v.arrayBuffer());
  return detectFileType(bytes)?.ext === 'jpg' ? bytes : null;
}

/** Nahratie jednej fotky inzerátu (už zmenšenej v prehliadači) s náhľadom. Vlastníka a počet overí databáza pred uložením súboru. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  if (!isSameOrigin(request)) return reply(403, { error: 'Neplatná požiadavka.' });
  const id = (await params).id.toLowerCase();
  if (!UUID.test(id)) return reply(404, { error: 'Inzerát neexistuje' });
  const { supa } = await requireStaff('broker', 'admin');
  const allowed = await supa.rpc('can_add_listing_photo', { p_id: id });
  if (allowed.error) return reply(409, { error: friendlyError(allowed.error.message) });

  const form = await request.formData().catch(() => null);
  const full = await jpeg(form?.get('full') ?? null, MAX_PHOTO_BYTES);
  const thumb = await jpeg(form?.get('thumb') ?? null, MAX_THUMB_BYTES);
  if (!full || !thumb) return reply(400, { error: 'Fotka sa nedá použiť. Skúste inú.' });
  const rawPos = String(form?.get('position') ?? '');
  const position = /^\d{1,3}$/.test(rawPos) ? Number(rawPos) : null;

  const path = `${id}/${crypto.randomUUID()}.jpg`;
  const saved = await Promise.all([uploadPrivateFile(AD_BUCKET, path, full, 'image/jpeg'), uploadPrivateFile(AD_BUCKET, thumbPath(path), thumb, 'image/jpeg')]);
  const cleanup = () => Promise.all([removePrivateFile(AD_BUCKET, path), removePrivateFile(AD_BUCKET, thumbPath(path))]);
  if (saved.includes(false)) {
    await cleanup();
    return reply(502, { error: 'Fotku sa nepodarilo uložiť. Skúste to znova.' });
  }
  const { error } = await supa.rpc('add_listing_photo', { p_id: id, p_path: path, p_position: position });
  if (error) {
    await cleanup();
    return reply(409, { error: friendlyError(error.message) });
  }
  return reply(200, { ok: true });
}
