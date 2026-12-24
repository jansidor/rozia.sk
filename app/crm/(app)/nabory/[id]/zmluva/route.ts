import { generateContract } from '@/lib/crm/contract-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Zmluva o sprostredkovaní (GET s voľbami v adrese; rovnaký výsledok ako z formulára so zdrojmi). Postup je v lib/crm/contract-route.ts. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  return generateContract(request, id, null);
}
