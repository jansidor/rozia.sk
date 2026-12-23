import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { keyRing } from './file-crypto';

/**
 * Šifrovanie krátkych tajomstiev v databáze (obnovovací token Google). AES-256-GCM s kľúčom ROZIA_FILE_KEY, viazané na vlastníka (AAD).
 * Formát: v1.<id kľúča>.<iv>.<šifrový text + značka>, všetko base64url. Bez kľúča sa nič neuloží (nikdy nie čistý text).
 */
export class SecretBoxError extends Error {}

export const sealAvailable = (env: Record<string, string | undefined> = process.env): boolean => {
  try { return keyRing(env).current !== null; } catch { return false; }
};

export function sealSecret(plain: string, owner: string, env: Record<string, string | undefined> = process.env): string {
  const cur = keyRing(env).current;
  if (!cur) throw new SecretBoxError('Šifrovací kľúč ROZIA_FILE_KEY nie je nastavený.');
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', cur.key, iv);
  c.setAAD(Buffer.from(`rozia-secret:${owner}`));
  const ct = Buffer.concat([c.update(plain, 'utf8'), c.final(), c.getAuthTag()]);
  return ['v1', cur.id, iv.toString('base64url'), ct.toString('base64url')].join('.');
}

export function openSecret(sealed: string, owner: string, env: Record<string, string | undefined> = process.env): string {
  const [v, id, ivB, ctB] = sealed.split('.');
  const key = id ? keyRing(env).keys.get(id) : undefined;
  if (v !== 'v1' || !key || !ivB || !ctB) throw new SecretBoxError('Uložený token sa nedá prečítať.');
  const ct = Buffer.from(ctB, 'base64url');
  if (ct.length < 17) throw new SecretBoxError('Uložený token je poškodený.');
  try {
    const d = createDecipheriv('aes-256-gcm', key, Buffer.from(ivB, 'base64url'));
    d.setAAD(Buffer.from(`rozia-secret:${owner}`));
    d.setAuthTag(ct.subarray(ct.length - 16));
    return Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]).toString('utf8');
  } catch {
    throw new SecretBoxError('Uložený token je poškodený.');
  }
}
