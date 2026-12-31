import { inflateRawSync } from 'node:zlib';

/**
 * Čistý text z .docx bez knižníc: .docx je zip, text je vo word/document.xml. Súbor sa nikam neukladá.
 * Limity chránia pred „zip bombou“ (rozbalený XML najviac MAX_DOCX_XML_BYTES). Chyby sú zrozumiteľné vety pre makléra.
 */
export const MAX_DOCX_BYTES = 2_000_000;
export const MAX_DOCX_XML_BYTES = 6_000_000;

export class DocxError extends Error {
  constructor(message: string, readonly status = 422) { super(message); }
}

const u16 = (b: Uint8Array, o: number) => (b[o] ?? 0) | ((b[o + 1] ?? 0) << 8);
const u32 = (b: Uint8Array, o: number) => (u16(b, o) | (u16(b, o + 2) << 16)) >>> 0;

/** Rozpozná starý binárny Word (.doc), aby sa dal dať jasný návod namiesto všeobecnej chyby. */
export const isLegacyDoc = (b: Uint8Array): boolean => b.length > 8 && [0xd0, 0xcf, 0x11, 0xe0].every((v, i) => b[i] === v);

export function readDocxXml(b: Uint8Array): string {
  if (isLegacyDoc(b)) throw new DocxError('Starý formát .doc sa nedá prečítať. Otvorte ho vo Worde a uložte ako .docx.', 415);
  if (!(b[0] === 0x50 && b[1] === 0x4b)) throw new DocxError('Súbor nie je Word dokument (.docx).', 415);
  // koniec centrálneho adresára (EOCD) hľadáme odzadu
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 65_535); i--) {
    if (u32(b, i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new DocxError('Súbor je poškodený alebo nie je .docx.', 422);
  const count = u16(b, eocd + 10);
  let p = u32(b, eocd + 16);
  for (let n = 0; n < count && p + 46 <= b.length; n++) {
    if (u32(b, p) !== 0x02014b50) break;
    const method = u16(b, p + 10), csize = u32(b, p + 20), usize = u32(b, p + 24);
    const nameLen = u16(b, p + 28), extraLen = u16(b, p + 30), commentLen = u16(b, p + 32), local = u32(b, p + 42);
    const name = Buffer.from(b.subarray(p + 46, p + 46 + nameLen)).toString('utf8');
    if (name === 'word/document.xml') {
      if (usize > MAX_DOCX_XML_BYTES) throw new DocxError('Dokument je príliš rozsiahly. Vložte len časť s údajmi klienta.', 413);
      if (u32(b, local) !== 0x04034b50) throw new DocxError('Súbor je poškodený.', 422);
      const start = local + 30 + u16(b, local + 26) + u16(b, local + 28);
      const data = b.subarray(start, start + csize);
      try {
        if (method === 0) return Buffer.from(data).toString('utf8');
        if (method === 8) return inflateRawSync(data, { maxOutputLength: MAX_DOCX_XML_BYTES }).toString('utf8');
      } catch {
        throw new DocxError('Dokument je poškodený alebo príliš rozsiahly.', 422);
      }
      throw new DocxError('Súbor je poškodený alebo nie je .docx.', 422);
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  throw new DocxError('V súbore sa nenašiel text dokumentu (nie je to Word .docx).', 422);
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** Z XML Wordu spraví čitateľný text: odseky a bunky tabuliek oddelí, značky zahodí, entity prevedie. */
export function docxXmlToText(xml: string): string {
  return xml
    .replace(/<w:tab\b[^>]*\/>/g, '\t')
    .replace(/<w:(?:br|cr)\b[^>]*\/>/g, '\n')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<\/w:tc>/g, '\t')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) => {
      if (e[0] === '#') {
        const cp = e[1]?.toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return cp > 0 && cp < 0x110000 ? String.fromCodePoint(cp) : '';
      }
      return ENTITIES[e.toLowerCase()] ?? '';
    })
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

export const docxToText = (b: Uint8Array): string => docxXmlToText(readDocxXml(b));
