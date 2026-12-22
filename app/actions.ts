'use server';

import { headers } from 'next/headers';
import { after } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { contactSchema, fieldErrors, GDPR_TEXT, HONEYPOT_FIELD, GDPR_TEXT_CONTACT, type FieldErrors } from '@/lib/schemas';
import { demoMode } from '@/lib/data';
import { sendLeadAck } from '@/lib/lead-mail';
import { pushTo } from '@/lib/crm/push';
import { leadPush } from '@/lib/crm/push-payload';
import { clientIp, FORM_LIMIT_PER_10_MIN, FORM_LIMIT_PER_DAY, throttleKey, TOO_MANY } from '@/lib/throttle';

export type FormState =
  | { status: 'idle' }
  | { status: 'error'; errors: FieldErrors; message?: string }
  | { status: 'ok' };

const UNAVAILABLE = 'Formulár je dočasne nedostupný. Napíšte nám, prosím, na info@rozia.sk.';

const clip = (v: string | null, max: number): string | null => (v == null ? null : v.slice(0, max));

type SaveResult = 'ok' | 'error' | 'limit';

async function saveLead(row: Record<string, unknown>): Promise<SaveResult> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const h = await headers();
  // Hlavičky posiela prehliadač (alebo robot) a databáza ich dĺžku neobmedzuje: uložíme len rozumnú časť.
  const full = { ...row, source_path: clip(h.get('referer'), 500), user_agent: clip(h.get('user-agent'), 300) };
  if (!url || !key) {
    // Lokálny vývoj a náhľad s ukážkovými dátami (ROZIA_DEMO_DATA, nikdy produkcia) bez databázy: lead len zalogujeme
    // bez osobných údajov. Inak je to v produkčnom builde chyba.
    if (process.env.NODE_ENV === 'production' && !demoMode) {
      console.error('[lead] Supabase nie je nakonfigurovaný, lead sa NEULOŽIL.');
      return 'error';
    }
    console.info('[lead:dev]', demoMode ? { kind: row.kind } : full);
    return 'ok';
  }
  const db = createClient(url, key, { auth: { persistSession: false } });
  // Limit odoslaní z jednej IP (0020). Pri chybe limitu (napr. migrácia ešte nie je spustená) lead radšej uložíme.
  const ip = clientIp((n) => h.get(n));
  if (ip) {
    const { data: allowed, error } = await db.rpc('form_throttle_hit', {
      p_key: throttleKey(ip, key), p_per_10min: FORM_LIMIT_PER_10_MIN, p_per_day: FORM_LIMIT_PER_DAY,
    });
    if (error) console.error('[lead] limit odoslaní sa nepodarilo overiť');
    else if (allowed === false) return 'limit';
  }
  const { error } = await db.from('leads').insert(full);
  if (error) console.error(`[lead] ${error.message}`);
  // Upozornenie do telefónu správcom (0054) po odoslaní odpovede; bez osobných údajov, chyba nikdy nezhodí formulár.
  if (!error) {
    const notify = () => pushTo('lead', { roles: ['admin'] }, leadPush(String(row.kind ?? '')));
    try { after(notify); } catch { void notify(); }
  }
  return error ? 'error' : 'ok';
}

const result = (r: SaveResult): FormState =>
  r === 'ok' ? { status: 'ok' } : { status: 'error', errors: {}, message: r === 'limit' ? TOO_MANY : UNAVAILABLE };

/** Skryté pole proti robotom (components/honeypot.tsx): robotovi tvrdíme úspech, nič neukladáme. */
function isBot(data: FormData): boolean {
  return String(data.get(HONEYPOT_FIELD) ?? '').trim() !== '';
}

export async function submitContact(_prev: FormState, data: FormData): Promise<FormState> {
  if (isBot(data)) return { status: 'ok' };
  const parsed = contactSchema.safeParse(Object.fromEntries(data));
  if (!parsed.success) return { status: 'error', errors: fieldErrors(parsed.error) };
  const { kind, name, phone, email, message, context, gdpr } = parsed.data;
  const saved = await saveLead({
    kind, name, phone, email: email || null, message, payload: context ? { context } : {},
    gdpr_consent: gdpr, gdpr_consent_text: GDPR_TEXT_CONTACT, marketing_consent: false,
  });
  // Potvrdenie klientovi (kontakt a dopyt). Chyba odoslania nikdy nezhodí uloženie dopytu.
  if (saved === 'ok') await sendLeadAck({ kind, name, email: email || null, gdpr });
  return result(saved);
}
