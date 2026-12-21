import { Zip, ZipPassThrough, strToU8 } from 'fflate';
import { requireStaff } from '@/lib/crm/session';
import { downloadPrivateFile } from '@/lib/crm/service';
import { AD_BUCKET, AD_COLUMNS, PORTALS, portalText, type Ad, type Portal } from '@/lib/crm/ads';
import { site } from '@/lib/site';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Balík inzerátu na ručné vloženie na portál: text pre každý portál a fotky v poradí. Posiela sa priebežne (viac fotiek by prekročilo limit odpovede). */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  if (!UUID.test(id)) return new Response('Neexistuje.', { status: 404 });
  const { supa } = await requireStaff('broker', 'admin');
  const [{ data }, { data: photoRows }] = await Promise.all([
    supa.from('crm_listings').select(`${AD_COLUMNS}, broker:staff(full_name)`).eq('id', id).maybeSingle(),
    supa.from('crm_listing_photos').select('storage_path').eq('listing_id', id).order('position').order('created_at').limit(30),
  ]);
  if (!data) return new Response('Neexistuje.', { status: 404 });
  const ad = data as unknown as Ad & { broker: { full_name: string } | { full_name: string }[] | null };
  const broker = Array.isArray(ad.broker) ? ad.broker[0] : ad.broker;
  const contact = { name: broker?.full_name ?? null, phone: site.phone, company: site.legal.companyName, ico: site.legal.ico };
  const photos = (photoRows ?? []) as { storage_path: string }[];

  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const zip = new Zip((err, chunk, final) => {
        if (cancelled) return;
        if (err) { cancelled = true; controller.error(err); return; }
        controller.enqueue(chunk);
        if (final) controller.close();
      });
      const add = (name: string, bytes: Uint8Array) => {
        const f = new ZipPassThrough(name);
        zip.add(f);
        f.push(bytes, true);
      };
      try {
        // BOM, aby Poznámkový blok vo Windows ukázal diakritiku
        for (const p of Object.keys(PORTALS) as Portal[]) add(`text-${p}.txt`, strToU8(`\uFEFF${ad.title}\n\n${portalText(ad, p, contact)}\n`.replace(/\n/g, '\r\n')));
        let lost = 0;
        for (const [i, row] of photos.entries()) {
          if (cancelled) return;
          const bytes = await downloadPrivateFile(AD_BUCKET, row.storage_path);
          if (bytes) add(`foto-${String(i + 1).padStart(2, '0')}.jpg`, bytes);
          else lost += 1;
        }
        if (lost > 0) add('CHYBAJU-FOTKY.txt', strToU8(`\uFEFFNepodarilo sa stiahnuť fotky: ${lost}. Skúste balík stiahnuť znova.\r\n`));
        zip.end();
      } catch (e) {
        if (!cancelled) controller.error(e);
      }
    },
    cancel() { cancelled = true; },
  });
  const name = ad.title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'inzerat';
  return new Response(stream, { headers: { 'content-type': 'application/zip', 'content-disposition': `attachment; filename="${name}.zip"`, 'cache-control': 'no-store' } });
}
