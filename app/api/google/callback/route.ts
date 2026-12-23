import { NextResponse, type NextRequest } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { requireStaff } from '@/lib/crm/session';
import { exchangeCode, googleConfigured, googleRedirectUri } from '@/lib/crm/google-calendar';
import { serviceClient, syncStaff } from '@/lib/crm/google-sync';
import { sealAvailable, sealSecret } from '@/lib/crm/secret-box';
import { site } from '@/lib/site';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const back = (params: Record<string, string>) => {
  const res = NextResponse.redirect(`${site.url}/crm/ucet/?${new URLSearchParams(params).toString()}#google`, 303);
  res.cookies.set('rozia_gstate', '', { path: '/api/google/', maxAge: 0 });
  return res;
};
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Návrat z Google: overí stav, vymení kód za obnovovací token, uloží ho zašifrovaný a spraví prvú synchronizáciu. */
export async function GET(request: NextRequest): Promise<Response> {
  const { me } = await requireStaff('broker', 'admin');
  const q = request.nextUrl.searchParams;
  const state = request.cookies.get('rozia_gstate')?.value ?? '';
  if (q.get('error')) return back({ chyba: 'Prepojenie s Google kalendárom ste nepovolili.' });
  const code = q.get('code') ?? '';
  if (!code || !state || !same(state, q.get('state') ?? '')) return back({ chyba: 'Prepojenie vypršalo, skúste to znova.' });
  const db = serviceClient();
  if (!db || !googleConfigured() || !sealAvailable()) return back({ chyba: 'Google kalendár zatiaľ nie je zapnutý.' });
  try {
    const { refreshToken } = await exchangeCode(code, googleRedirectUri(site.url));
    const { error } = await db.from('google_calendar_links').upsert({ staff_id: me.id, enc_token: sealSecret(refreshToken, me.id), calendar_id: 'primary', last_error: null, created_at: new Date().toISOString() });
    if (error) throw new Error('uloženie');
  } catch {
    return back({ chyba: 'Prepojenie sa nepodarilo. Skúste to znova.' });
  }
  const r = await syncStaff(db, me.id);
  return back(r.error ? { chyba: r.error } : { ok: `Kalendár je prepojený, do Google sa zapísalo ${r.created} udalostí.` });
}
