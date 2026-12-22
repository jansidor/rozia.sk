import { describe, expect, it } from 'vitest';
import { DOC_BLOCKS, FILE_KIND_LABEL, blockOfKind, detectFileType, fileExtFromName, formatSize, isOpenRequest, mandateFilePath } from '../lib/crm/legal';
import { safeBack } from '../lib/crm/legal-paths';

const bytes = (...v: number[]) => new Uint8Array([...v, 0, 0, 0, 0]);
const ID = '0b4c8a52-1f1e-4c1a-9a51-2f7f6a3d9e10';

describe('detectFileType', () => {
  it('pozná PDF, JPEG a PNG podľa obsahu', () => {
    expect(detectFileType(bytes(0x25, 0x50, 0x44, 0x46, 0x2d))?.ext).toBe('pdf');
    expect(detectFileType(bytes(0xff, 0xd8, 0xff, 0xe0))?.ext).toBe('jpg');
    expect(detectFileType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))?.ext).toBe('png');
  });
  it('pozná DOCX, odmietne zip bez Wordu, makrá a spustiteľné súbory', () => {
    const zip = (body: string) => new Uint8Array([0x50, 0x4b, 0x03, 0x04, ...new TextEncoder().encode(body)]);
    expect(detectFileType(zip('[Content_Types].xml word/document.xml'))?.ext).toBe('docx');
    expect(detectFileType(zip('[Content_Types].xml word/document.xml word/vbaProject.bin'))).toBeNull();
    expect(detectFileType(zip('photo.jpg'))).toBeNull();
    expect(detectFileType(bytes(0x4d, 0x5a, 0x90))).toBeNull();
    expect(detectFileType(new Uint8Array())).toBeNull();
    expect(detectFileType(new TextEncoder().encode('<html><script>alert(1)</script>'))).toBeNull();
  });
});

describe('cesty a popisy', () => {
  it('cesta súboru patrí do náboru a zodpovedá databázovému tvaru', () => {
    const p = mandateFilePath(ID, ID, 'pdf');
    expect(p).toMatch(new RegExp(`^${ID}/[0-9a-f-]{36}\\.pdf$`));
  });
  it('návrat po akcii je len detail náboru alebo žiadosti', () => {
    expect(safeBack(`/crm/nabory/${ID}/`, '/crm/')).toBe(`/crm/nabory/${ID}/`);
    expect(safeBack(`/crm/pravnik/${ID}/`, '/crm/')).toBe(`/crm/pravnik/${ID}/`);
    expect(safeBack(`/crm/nabory/${ID}/?zalozka=dokumentacia`, '/crm/')).toBe(`/crm/nabory/${ID}/?zalozka=dokumentacia`);
    expect(safeBack(`/crm/nabory/${ID}/?zalozka=iba`, '/crm/')).toBe('/crm/');
    for (const bad of ['https://evil.sk/', '//evil.sk', '/crm/nabory/', `/crm/provizie/${ID}/`, `/crm/nabory/${ID}/../../x`, undefined, 5]) {
      expect(safeBack(bad, '/crm/')).toBe('/crm/');
    }
  });
  it('veľkosť a otvorená žiadosť', () => {
    expect(formatSize(500)).toBe('1 kB');
    expect(formatSize(2.5 * 1024 * 1024)).toBe('2,5 MB');
    expect(isOpenRequest('vratene')).toBe(true);
    expect(isOpenRequest('vypracovane')).toBe(false);
  });
});

describe('bloky Dokumentácie', () => {
  it('každý druh súboru patrí do práve jedného bloku, v poradí ako v pôvodnom CRM', () => {
    expect(DOC_BLOCKS.map((b) => b.id)).toEqual(['pravna_poziadavka', 'vypracovana', 'obchod', 'odmena']);
    for (const kind of Object.keys(FILE_KIND_LABEL)) expect(DOC_BLOCKS.filter((b) => (b.kinds as string[]).includes(kind))).toHaveLength(1);
  });
  it('už nahrané súbory sa zaradia do zodpovedajúceho bloku', () => {
    expect(blockOfKind('lv')).toBe('pravna_poziadavka');
    expect(blockOfKind('ine')).toBe('pravna_poziadavka');
    expect(blockOfKind('navrh_zmluvy')).toBe('vypracovana');
    expect(blockOfKind('podpisana_zmluva')).toBe('obchod');
    expect(blockOfKind('odmena')).toBe('odmena');
  });
  it('prípona z názvu súboru', () => {
    expect(fileExtFromName('Zmluva.PDF')).toBe('pdf');
    expect(fileExtFromName('foto.jpeg')).toBe('jpg');
    expect(fileExtFromName('skript.exe')).toBeNull();
    expect(fileExtFromName('bez-pripony')).toBeNull();
  });
});
