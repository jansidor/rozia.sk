/** Rozhodnutie o prístupe do CRM (čistá funkcia, aby sa dala testovať). Vráti cestu presmerovania alebo null. */
export const CRM_HOME = '/crm/';
export const CRM_LOGIN = '/crm/login/';
export const CRM_FORGOT = '/crm/zabudnute-heslo/';
export const CRM_CONFIRM = '/crm/auth/confirm/';
export const CRM_ACCOUNT = '/crm/ucet/';

/** Stránky dostupné bez prihlásenia: prihlásenie, žiadosť o nové heslo a potvrdenie odkazu z e-mailu (pozvánka, obnova hesla). */
const PUBLIC = new Set(['/crm/login', CRM_LOGIN, '/crm/zabudnute-heslo', CRM_FORGOT, '/crm/auth/confirm', CRM_CONFIRM]);

export function crmRedirect(pathname: string, signedIn: boolean): string | null {
  const isLogin = pathname === '/crm/login' || pathname === CRM_LOGIN;
  if (!signedIn && !PUBLIC.has(pathname)) return CRM_LOGIN;
  if (signedIn && isLogin) return CRM_HOME;
  return null;
}

/** Odkaz z e-mailu Supabase: pozvánka, obnova hesla, potvrdenie e-mailu, magický odkaz a zmena e-mailu. */
export type EmailLinkType = 'invite' | 'recovery' | 'signup' | 'magiclink' | 'email_change';
const EMAIL_LINK_TYPES: readonly string[] = ['invite', 'recovery', 'signup', 'magiclink', 'email_change'];
export const isEmailLinkType = (v: unknown): v is EmailLinkType => typeof v === 'string' && EMAIL_LINK_TYPES.includes(v);
/** Po pozvánke a obnove hesla sa nastavuje heslo, ostatné odkazy vedú rovno do CRM. */
export const needsNewPassword = (t: EmailLinkType): boolean => t === 'invite' || t === 'recovery';

/** Jednorazový kód z odkazu v e-maile (token_hash, pri PKCE s predponou pkce_). */
export const isTokenHash = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{8,200}$/.test(v);

/** Pravidlá nového hesla (kontroluje server pred odoslaním do Supabase). Vráti chybu alebo null. */
export function passwordProblem(password: string, confirm: string): string | null {
  if (password.length < 10) return 'Heslo musí mať aspoň 10 znakov.';
  if (password.length > 72) return 'Heslo môže mať najviac 72 znakov.';
  if (password !== confirm) return 'Heslá sa nezhodujú.';
  return null;
}
