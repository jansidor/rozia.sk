import { describe, expect, it, vi } from 'vitest';
import { deflateRawSync } from 'node:zlib';

vi.mock('server-only', () => ({}));
import { redactForClientText, sanitizeClientDraft } from '../lib/crm/client-text';
import { readClientText } from '../lib/crm/client-text-api';
import { DocxError, docxToText } from '../lib/crm/docx-text';

// Vymyslený klient „VZOREC“, nie skutočná osoba.
const TODAY = new Date('2026-12-31T12:00:00Z');
const SAMPLE = { has_client: true, given_names: 'Jozef', surname: 'Vzorový', phone: '+421 900 111 222', email: 'Jozef@Example.com', address: 'Vzorová 1, 034 01 Ružomberok', birth_date: '1980-02-29' };

function zip(name: string, content: string): Uint8Array {
  const data = deflateRawSync(Buffer.from(content, 'utf8'));
  const n = Buffer.from(name);
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(content.length, 22); local.writeUInt16LE(n.length, 26);
  const cen = Buffer.alloc(46); cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(8, 10); cen.writeUInt32LE(data.length, 20); cen.writeUInt32LE(Buffer.byteLength(content), 24); cen.writeUInt16LE(n.length, 28); cen.writeUInt32LE(0, 42);
  const eocd = Buffer.alloc(22); eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(1, 8); eocd.writeUInt16LE(1, 10); eocd.writeUInt32LE(46 + n.length, 12); eocd.writeUInt32LE(30 + n.length + data.length, 16);
  return new Uint8Array(Buffer.concat([local, n, data, cen, n, eocd]));
}

describe('vyplnenie klienta z textu', () => {
  it('prijme meno, telefón, e-mail, adresu a dátum', () => {
    expect(sanitizeClientDraft(SAMPLE, TODAY)).toEqual({ full_name: 'Jozef Vzorový', phone: '+421 900 111 222', email: 'jozef@example.com', address: 'Vzorová 1, 034 01 Ružomberok', birth_date: '1980-02-29' });
  });
  it('bez klienta → null; nepoznané kľúče a zlé hodnoty sa zahodia', () => {
    expect(sanitizeClientDraft({ has_client: false }, TODAY)).toBeNull();
    expect(sanitizeClientDraft('x', TODAY)).toBeNull();
    const d = sanitizeClientDraft({ ...SAMPLE, phone: 'zavolať', email: 'nie e-mail', iban: 'SK00', rodne_cislo: '800101/1234' }, TODAY)!;
    expect(Object.keys(d).sort()).toEqual(['address', 'birth_date', 'full_name']);
  });
  it('rodné číslo a číslo dokladu sa nikdy nevráti', () => {
    const d = sanitizeClientDraft({ ...SAMPLE, surname: 'Vzorový 800101/1234', address: 'Vzorová 1, EA123456', phone: '800101/1234' }, TODAY)!;
    expect(JSON.stringify(d)).not.toMatch(/800101|1234|EA123456/);
  });
  it('pred odoslaním vymaže rodné čísla a doklady, telefón ostane', () => {
    const r = redactForClientText('RČ 800101/1234, 8001011234, OP EA123456, tel. +421 900 111 222, 0900 111 222');
    expect(r).not.toMatch(/800101|EA123456/);
    expect(r).toContain('+421 900 111 222');
    expect(r).toContain('0900 111 222');
  });
  it('odošle vymazaný text, bez rodného čísla', async () => {
    let sent = '';
    const f = (async (_u: unknown, init: { body: string }) => { sent = init.body; return new Response(JSON.stringify({ content: [{ type: 'tool_use', name: 'fill_client', input: SAMPLE }] })); }) as unknown as typeof fetch;
    const out = await readClientText('Jozef Vzorový, RČ 800101/1234', 'k', f);
    expect(out?.full_name).toBe('Jozef Vzorový');
    expect(sent).not.toContain('800101');
  });
});

describe('čítanie .docx', () => {
  const xml = '<w:document><w:body><w:p><w:r><w:t>Meno:</w:t></w:r><w:tab/><w:r><w:t>Jozef &amp; Vzorový</w:t></w:r></w:p><w:p><w:r><w:t>Tel: 0900 111 222</w:t></w:r></w:p></w:body></w:document>';
  it('vytiahne text z odsekov', () => {
    expect(docxToText(zip('word/document.xml', xml))).toBe('Meno:\tJozef & Vzorový\nTel: 0900 111 222');
  });
  it('nečitateľné súbory dajú zrozumiteľnú chybu', () => {
    expect(() => docxToText(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]))).toThrow(DocxError);
    expect(() => docxToText(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0, 0, 0]))).toThrow(/\.docx/);
    expect(() => docxToText(zip('word/iny.xml', xml))).toThrow(/nenašiel/);
  });
  it('zip bomba sa odmietne', () => {
    expect(() => docxToText(zip('word/document.xml', '<w:t>' + 'a'.repeat(7_000_000) + '</w:t>'))).toThrow(DocxError);
  });
});
