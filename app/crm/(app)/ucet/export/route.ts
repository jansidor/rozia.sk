import { requireStaff } from '@/lib/crm/session';
import { buildExport, exportFileName, type Row } from '@/lib/crm/export';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const PAGE = 1000;

/** Export všetkých dát prihláseného makléra jedným klikom (ZIP s CSV). Dotazy idú v jeho mene, takže RLS nepustí nič navyše. */
export async function GET(): Promise<Response> {
  const { supa, me } = await requireStaff('broker', 'admin');
  const now = new Date();
  try {
    const bytes = await buildExport(me.id, me.fullName, now, async (table, by, values) => {
      const out: Row[] = [];
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await supa.from(table).select('*').in(by, values).order('id').range(from, from + PAGE - 1);
        if (error) throw new Error(error.message);
        out.push(...((data ?? []) as Row[]));
        if (!data || data.length < PAGE) break;
      }
      return out;
    });
    return new Response(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/zip' }), {
      headers: { 'content-disposition': `attachment; filename="${exportFileName(now)}"`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
    });
  } catch {
    return new Response('Export sa nepodaril. Skúste to znova.', { status: 500, headers: { 'cache-control': 'no-store' } });
  }
}
