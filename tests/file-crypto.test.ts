import { describe, expect, it } from 'vitest';
import { FileKeyError, generateKey, keyFingerprint, keyRing, openFile, rewrapMeta, sealFile, selfTest } from '../lib/crm/file-crypto';

const ring = (env: Record<string, string | undefined>) => keyRing(env);
const K1 = generateKey('k1');
const K2 = generateKey('k2');
const PATH = '0b4c8a52-1f1e-4c1a-9a51-2f7f6a3d9e10/6b4c8a52-1f1e-4c1a-9a51-2f7f6a3d9e11.pdf';
const plain = new TextEncoder().encode('%PDF-1.7 tajný list vlastníctva');

describe('kľúče z prostredia', () => {
  it('bez kľúča je šifrovanie vypnuté, chybný tvar je chyba (nie ticho bez šifrovania)', () => {
    expect(ring({}).current).toBeNull();
    expect(ring({ ROZIA_FILE_KEY: '  ' }).current).toBeNull();
    expect(() => ring({ ROZIA_FILE_KEY: 'abc' })).toThrow(FileKeyError);
    expect(() => ring({ ROZIA_FILE_KEY: 'k1:' + Buffer.alloc(16).toString('base64') })).toThrow(/nesprávny tvar/);
    expect(() => ring({ ROZIA_FILE_KEY: 'zlé id:' + Buffer.alloc(32).toString('base64') })).toThrow(FileKeyError);
  });
  it('starý kľúč slúži len na čítanie, rovnaké id s inou hodnotou je chyba', () => {
    const r = ring({ ROZIA_FILE_KEY: K2, ROZIA_FILE_KEY_OLD: K1 });
    expect(r.current?.id).toBe('k2');
    expect([...r.keys.keys()]).toEqual(['k2', 'k1']);
    expect(() => ring({ ROZIA_FILE_KEY: K1, ROZIA_FILE_KEY_OLD: generateKey('k1') })).toThrow(/dvakrát/);
  });
});

describe('šifrovanie súboru', () => {
  const r = ring({ ROZIA_FILE_KEY: K1 });
  it('zašifruje a dešifruje, šifrový text nie je čitateľný a nie je rovnaký dvakrát', () => {
    const a = sealFile(plain, PATH, r);
    const b = sealFile(plain, PATH, r);
    expect(a.cipher.length).toBe(plain.length + 16);
    expect(Buffer.from(a.cipher).includes(Buffer.from('tajný'))).toBe(false);
    expect(a.cipher.equals(b.cipher)).toBe(false);
    expect(a.meta.keyId).toBe('k1');
    expect(openFile(a.cipher, a.meta, PATH, r).equals(Buffer.from(plain))).toBe(true);
  });
  it('zmenený obsah, iná cesta, iný kľúč aj zmenená značka zlyhajú', () => {
    const { cipher, meta } = sealFile(plain, PATH, r);
    const tampered = Buffer.from(cipher); tampered[3] = tampered[3]! ^ 1;
    expect(() => openFile(tampered, meta, PATH, r)).toThrow(/dešifrovať/);
    expect(() => openFile(cipher, meta, PATH.replace('.pdf', '.png'), r)).toThrow(FileKeyError);
    expect(() => openFile(cipher, meta, PATH, ring({ ROZIA_FILE_KEY: generateKey('k1') }))).toThrow(FileKeyError);
    expect(() => openFile(cipher.subarray(0, 8), meta, PATH, r)).toThrow(FileKeyError);
    expect(() => openFile(cipher, { ...meta, wrappedDek: 'AAAA' }, PATH, r)).toThrow(/poškodený/);
  });
  it('chýbajúci kľúč dá jasnú správu s id kľúča', () => {
    const { cipher, meta } = sealFile(plain, PATH, r);
    expect(() => openFile(cipher, meta, PATH, ring({ ROZIA_FILE_KEY: K2 }))).toThrow(/„k1“/);
    expect(() => openFile(cipher, meta, PATH, ring({}))).toThrow(/„k1“/);
  });
  it('bez kľúča sa nedá zašifrovať', () => {
    expect(() => sealFile(plain, PATH, ring({}))).toThrow(/nie je zapnuté/);
  });
});

describe('výmena kľúča', () => {
  it('prebalenie zmení len zabalený kľúč, súbor sa dešifruje novým kľúčom aj bez starého', () => {
    const old = ring({ ROZIA_FILE_KEY: K1 });
    const { cipher, meta } = sealFile(plain, PATH, old);
    const both = ring({ ROZIA_FILE_KEY: K2, ROZIA_FILE_KEY_OLD: K1 });
    const next = rewrapMeta(meta, PATH, both);
    expect(next.keyId).toBe('k2');
    expect(next.iv).toBe(meta.iv);
    expect(next.wrappedDek).not.toBe(meta.wrappedDek);
    expect(openFile(cipher, next, PATH, ring({ ROZIA_FILE_KEY: K2 })).equals(Buffer.from(plain))).toBe(true);
    expect(() => rewrapMeta(meta, PATH, ring({ ROZIA_FILE_KEY: K2 }))).toThrow(/starý kľúč/);
  });
});

describe('záloha kľúča', () => {
  it('odtlačok je stály a skúška kľúča prejde len s platným kľúčom', () => {
    const r = ring({ ROZIA_FILE_KEY: K1 });
    expect(selfTest(r)).toBe(keyFingerprint(r.current!.key));
    expect(keyFingerprint(r.current!.key)).toMatch(/^[0-9a-f]{16}$/);
    expect(keyFingerprint(ring({ ROZIA_FILE_KEY: K2 }).current!.key)).not.toBe(selfTest(r));
    expect(() => selfTest(ring({}))).toThrow(FileKeyError);
  });
  it('generovaný kľúč má 32 bajtov a pýta si rozumné id', () => {
    expect(Buffer.from(generateKey('k7').split(':')[1]!, 'base64')).toHaveLength(32);
    expect(() => generateKey('zlé id!')).toThrow(FileKeyError);
  });
});
