/**
 * Šifrovanie dokumentov v úložisku (nad rámec šifrovania disku v Supabase). Len `node:crypto`, žiadne cudzie balíky.
 *
 * Obálkové šifrovanie: každý súbor má vlastný náhodný kľúč (DEK), ním sa zašifruje obsah (AES-256-GCM). DEK je zabalený hlavným
 * kľúčom (KEK, premenná prostredia ROZIA_FILE_KEY) a ide do databázy. Výmena hlavného kľúča = prebalenie DEK, súbory sa nemenia.
 * Obsah aj zabalený DEK sú viazané na cestu súboru (AAD), takže zašifrovaný súbor nejde podstrčiť pod inú cestu.
 * Formát objektu v úložisku: šifrový text || 16 B autentifikačná značka. IV a zabalený DEK sú v DB (mandate_files.enc_*).
 *
 * ROZIA_FILE_KEY = "<id>:<32 B v base64>" (id napr. k1), ROZIA_FILE_KEY_OLD = zoznam starších kľúčov oddelený čiarkou (na čítanie).
 * Nenastavený ROZIA_FILE_KEY = šifrovanie je vypnuté (nahrávanie ako predtým). Nastavený, ale nesprávny = chyba, nikdy ticho bez šifrovania.
 * Súbor, ktorý nemá enc_*, je nezašifrovaný (staré súbory) a číta sa ako predtým.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const ALG = 'aes-256-gcm';
const IV_LEN = 12;
const TAG_LEN = 16;
const KEY_LEN = 32;
const ID_RE = /^[A-Za-z0-9_-]{1,16}$/;

export class FileKeyError extends Error {}

export interface SealMeta { keyId: string; wrappedDek: string; iv: string }
export interface KeyRing { current: { id: string; key: Buffer } | null; keys: Map<string, Buffer> }

function parseEntry(raw: string, name: string): { id: string; key: Buffer } {
  const i = raw.indexOf(':');
  const id = i > 0 ? raw.slice(0, i) : '';
  const key = i > 0 ? Buffer.from(raw.slice(i + 1), 'base64') : Buffer.alloc(0);
  if (!ID_RE.test(id) || key.length !== KEY_LEN) throw new FileKeyError(`${name} má nesprávny tvar (čakám <id>:<32 bajtov v base64>).`);
  return { id, key };
}

/** Kľúče z prostredia. Žiadny kľúč = šifrovanie vypnuté (current null). Chybný tvar vyhodí FileKeyError. */
export function keyRing(env: Record<string, string | undefined> = process.env): KeyRing {
  const keys = new Map<string, Buffer>();
  const cur = env.ROZIA_FILE_KEY?.trim();
  const current = cur ? parseEntry(cur, 'ROZIA_FILE_KEY') : null;
  if (current) keys.set(current.id, current.key);
  for (const part of (env.ROZIA_FILE_KEY_OLD ?? '').split(',').map((s) => s.trim()).filter(Boolean)) {
    const old = parseEntry(part, 'ROZIA_FILE_KEY_OLD');
    if (keys.has(old.id) && !keys.get(old.id)!.equals(old.key)) throw new FileKeyError(`Kľúč ${old.id} je v nastavení dvakrát s rôznou hodnotou.`);
    keys.set(old.id, old.key);
  }
  return { current, keys };
}

const aadOf = (path: string) => Buffer.from(`rozia-file:${path}`);
const dekAadOf = (path: string) => Buffer.from(`rozia-dek:${path}`);

function gcmEncrypt(key: Buffer, iv: Buffer, aad: Buffer, plain: Uint8Array): Buffer {
  const c = createCipheriv(ALG, key, iv);
  c.setAAD(aad);
  return Buffer.concat([c.update(plain), c.final(), c.getAuthTag()]);
}

function gcmDecrypt(key: Buffer, iv: Buffer, aad: Buffer, data: Uint8Array): Buffer {
  if (data.length < TAG_LEN) throw new FileKeyError('Súbor je poškodený.');
  const buf = Buffer.from(data.buffer, data.byteOffset, data.length);
  const d = createDecipheriv(ALG, key, iv);
  d.setAAD(aad);
  d.setAuthTag(buf.subarray(buf.length - TAG_LEN));
  try {
    return Buffer.concat([d.update(buf.subarray(0, buf.length - TAG_LEN)), d.final()]);
  } catch {
    throw new FileKeyError('Súbor sa nepodarilo dešifrovať (iný kľúč alebo poškodený súbor).');
  }
}

function wrapDek(kek: Buffer, dek: Buffer, path: string): string {
  const iv = randomBytes(IV_LEN);
  return Buffer.concat([iv, gcmEncrypt(kek, iv, dekAadOf(path), dek)]).toString('base64');
}

function unwrapDek(kek: Buffer, wrapped: string, path: string): Buffer {
  const raw = Buffer.from(wrapped, 'base64');
  if (raw.length !== IV_LEN + KEY_LEN + TAG_LEN) throw new FileKeyError('Zabalený kľúč súboru je poškodený.');
  return gcmDecrypt(kek, raw.subarray(0, IV_LEN), dekAadOf(path), raw.subarray(IV_LEN));
}

/** Zašifruje súbor aktuálnym kľúčom. `path` je cesta objektu v úložisku (viaže sa do šifry). Bez kľúča vyhodí FileKeyError. */
export function sealFile(plain: Uint8Array, path: string, ring: KeyRing = keyRing()): { cipher: Buffer; meta: SealMeta } {
  if (!ring.current) throw new FileKeyError('Šifrovanie dokumentov nie je zapnuté (chýba ROZIA_FILE_KEY).');
  const dek = randomBytes(KEY_LEN);
  const iv = randomBytes(IV_LEN);
  const cipher = gcmEncrypt(dek, iv, aadOf(path), plain);
  return { cipher, meta: { keyId: ring.current.id, wrappedDek: wrapDek(ring.current.key, dek, path), iv: iv.toString('base64') } };
}

/** Dešifruje súbor. Chýbajúci kľúč s daným id vyhodí FileKeyError s jasnou správou. */
export function openFile(cipher: Uint8Array, meta: SealMeta, path: string, ring: KeyRing = keyRing()): Buffer {
  const kek = ring.keys.get(meta.keyId);
  if (!kek) throw new FileKeyError(`Súbor je zašifrovaný kľúčom „${meta.keyId}“, ktorý server nemá (ROZIA_FILE_KEY, ROZIA_FILE_KEY_OLD).`);
  const iv = Buffer.from(meta.iv, 'base64');
  if (iv.length !== IV_LEN) throw new FileKeyError('Údaje o šifrovaní súboru sú poškodené.');
  return gcmDecrypt(unwrapDek(kek, meta.wrappedDek, path), iv, aadOf(path), cipher);
}

/** Prebalí kľúč súboru novým hlavným kľúčom (výmena kľúča); súbor v úložisku sa nemení. */
export function rewrapMeta(meta: SealMeta, path: string, ring: KeyRing = keyRing()): SealMeta {
  if (!ring.current) throw new FileKeyError('Chýba nový kľúč ROZIA_FILE_KEY.');
  const old = ring.keys.get(meta.keyId);
  if (!old) throw new FileKeyError(`Chýba starý kľúč „${meta.keyId}“ (ROZIA_FILE_KEY_OLD).`);
  const dek = unwrapDek(old, meta.wrappedDek, path);
  return { keyId: ring.current.id, wrappedDek: wrapDek(ring.current.key, dek, path), iv: meta.iv };
}

/** Nový hlavný kľúč v tvare na vloženie do ROZIA_FILE_KEY. */
export const generateKey = (id = 'k1'): string => {
  if (!ID_RE.test(id)) throw new FileKeyError('Id kľúča má mať 1 až 16 znakov (písmená, čísla, _ a -).');
  return `${id}:${randomBytes(KEY_LEN).toString('base64')}`;
};

/** Odtlačok kľúča na porovnanie zálohy s kľúčom v prostredí (z neho sa kľúč obnoviť nedá). */
export const keyFingerprint = (key: Buffer): string =>
  createHash('sha256').update('rozia-file-key:').update(key).digest('hex').slice(0, 16);

/** Skúška kľúča: zašifruje a dešifruje vzorku. Vráti odtlačok, alebo vyhodí FileKeyError. */
export function selfTest(ring: KeyRing): string {
  if (!ring.current) throw new FileKeyError('Kľúč nie je nastavený.');
  const sample = randomBytes(64);
  const { cipher, meta } = sealFile(sample, 'self-test', ring);
  if (!openFile(cipher, meta, 'self-test', ring).equals(sample)) throw new FileKeyError('Skúška kľúča zlyhala.');
  return keyFingerprint(ring.current.key);
}
