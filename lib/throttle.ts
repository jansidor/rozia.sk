import { createHmac } from 'node:crypto';

/** Limit formulárov webu z jednej IP adresy (databázová funkcia form_throttle_hit, migrácia 0020). */
export const FORM_LIMIT_PER_10_MIN = 5;
export const FORM_LIMIT_PER_DAY = 30;
export const TOO_MANY = 'Formulár ste odoslali viackrát za krátky čas. Skúste to, prosím, o pár minút alebo nám napíšte na info@rozia.sk.';

/**
 * IP adresa návštevníka z hlavičiek, ktoré nastavuje Vercel (x-real-ip, inak prvá adresa v x-forwarded-for).
 * Bez adresy vráti null a limit sa neuplatní.
 */
export function clientIp(get: (name: string) => string | null): string | null {
  const real = get('x-real-ip')?.trim();
  const forwarded = get('x-forwarded-for')?.split(',')[0]?.trim();
  const ip = real || forwarded || '';
  return /^[0-9a-fA-F:.]{2,45}$/.test(ip) ? ip.toLowerCase() : null;
}

/** Do databázy ide len HMAC adresy (nie adresa samotná), kľúčom je tajomstvo servera. */
export function throttleKey(ip: string, secret: string): string {
  return createHmac('sha256', secret).update(`form-throttle:${ip}`).digest('hex');
}
