import { NextResponse } from 'next/server';
import { randomBytes } from 'node:crypto';
import { requireStaff } from '@/lib/crm/session';
import { googleAuthUrl, googleConfigured, googleRedirectUri } from '@/lib/crm/google-calendar';
import { sealAvailable } from '@/lib/crm/secret-box';
import { site } from '@/lib/site';

export const dynamic = 'force-dynamic';

/** Začiatok prepojenia s Google kalendárom: nastaví jednorazový stav (cookie) a presmeruje na súhlas Google. */
export async function GET(): Promise<Response> {
  await requireStaff('broker', 'admin');
  if (!googleConfigured() || !sealAvailable()) return NextResponse.redirect(`${site.url}/crm/ucet/?chyba=${encodeURIComponent('Google kalendár zatiaľ nie je zapnutý.')}#google`, 303);
  const state = randomBytes(24).toString('hex');
  const res = NextResponse.redirect(googleAuthUrl(process.env.GOOGLE_CLIENT_ID as string, googleRedirectUri(site.url), state), 303);
  res.cookies.set('rozia_gstate', state, { httpOnly: true, secure: true, sameSite: 'lax', path: '/api/google/', maxAge: 600 });
  return res;
}
