import { NextResponse } from 'next/server';
import { requireStaff } from '@/lib/crm/session';
import { templateSignedUrl } from '@/lib/crm/service';
import { SIGNED_URL_TTL, TEMPLATES_BUCKET, downloadName, isTemplateCode, isTemplatePath } from '@/lib/crm/templates';

/**
 * Stiahnutie prázdnej šablóny z knižnice (/crm/sablony/<kód>/): len maklér a admin. Riadok šablóny sa číta v mene používateľa (RLS),
 * súbor sa vydá cez podpísaný odkaz platný 60 s. Nič sa nevypĺňa ani neukladá.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const back = (request: Request, msg: string) =>
  NextResponse.redirect(new URL(`/crm/sablony/?chyba=${encodeURIComponent(msg)}`, request.url), 303);

export async function GET(request: Request, { params }: { params: Promise<{ code: string }> }): Promise<Response> {
  const { code } = await params;
  const { supa } = await requireStaff('broker', 'admin');
  if (!isTemplateCode(code)) return back(request, 'Šablóna neexistuje.');
  const { data } = await supa
    .from('document_templates')
    .select('code, format, storage_path')
    .eq('code', code)
    .order('version', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data || !isTemplatePath(data.storage_path)) return back(request, 'Šablóna neexistuje.');
  const bucket = process.env.CRM_TEMPLATES_BUCKET || TEMPLATES_BUCKET;
  const signed = await templateSignedUrl(data.storage_path, bucket, SIGNED_URL_TTL, downloadName(data.code, data.format));
  if (!signed) return back(request, 'Súbor šablóny sa nepodarilo pripraviť. Skúste to znova alebo dajte vedieť správcovi.');
  const res = NextResponse.redirect(signed, 303);
  res.headers.set('cache-control', 'no-store');
  return res;
}
