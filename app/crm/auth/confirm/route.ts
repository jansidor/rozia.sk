import { redirect } from 'next/navigation';
import type { NextRequest } from 'next/server';
import { crmClient } from '@/lib/crm/session';
import { CRM_ACCOUNT, CRM_LOGIN, isEmailLinkType } from '@/lib/crm/guard';

export const dynamic = 'force-dynamic';

/**
 * Odkaz z e-mailu (pozvánka, obnova hesla). Šablóny e-mailov v Supabase smerujú sem:
 * {{ .SiteURL }}/crm/auth/confirm/?token_hash={{ .TokenHash }}&type=invite (alebo type=recovery).
 * Overí jednorazový kód, nastaví reláciu (httpOnly cookies) a pošle používateľa nastaviť heslo.
 */
export async function GET(request: NextRequest) {
  const tokenHash = request.nextUrl.searchParams.get('token_hash') ?? '';
  const type = request.nextUrl.searchParams.get('type');
  if (!isEmailLinkType(type) || !/^[A-Za-z0-9_-]{8,200}$/.test(tokenHash)) redirect(`${CRM_LOGIN}?odkaz=neplatny`);
  const supa = await crmClient();
  const { error } = await supa.auth.verifyOtp({ type, token_hash: tokenHash });
  if (error) redirect(`${CRM_LOGIN}?odkaz=neplatny`);
  redirect(`${CRM_ACCOUNT}?heslo=1`);
}
