import { requireStaff } from '@/lib/crm/session';
import { cityParts, searchTowns, streetsOf, townById } from '@/lib/crm/nehnutelnosti-locations';

export const dynamic = 'force-dynamic';

/** Lokality z číselníka Nehnutelnosti.sk: ?q= hľadá obec, ?obec= vráti jej časti a ulice. */
export async function GET(request: Request): Promise<Response> {
  await requireStaff('broker', 'admin');
  const p = new URL(request.url).searchParams;
  const town = townById(Number(p.get('obec') ?? NaN));
  const body = p.has('obec')
    ? { parts: town ? cityParts(town.id) : [], streets: town ? streetsOf(town.id) : [] }
    : { towns: searchTowns((p.get('q') ?? '').slice(0, 60)).map((t) => ({ id: t.id, name: t.name, district: t.district })) };
  return Response.json(body, { headers: { 'cache-control': 'no-store' } });
}
