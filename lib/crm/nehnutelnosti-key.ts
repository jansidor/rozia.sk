import { createHmac, timingSafeEqual } from 'node:crypto';

export { feedKey } from './nehnutelnosti';
export const same = (given: string, expected: string): boolean => {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
};
/** Podpis adresy fotky: adresa je stála (portál podľa nej pozná, že sa fotka nezmenila) a bez kľúča sa nedá uhádnuť. */
export const photoSignature = (key: string, id: string): string => createHmac('sha256', key).update(`foto:${id}`).digest('hex').slice(0, 40);
