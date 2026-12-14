import { generate } from '@/lib/crm/doc-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  return generate(request, (await params).id, 'rezervacia');
}
