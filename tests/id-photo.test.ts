import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
import { ID_PHOTO_TOOL, detectImage, parseBirthDate, sanitizeIdDraft } from '../lib/crm/id-photo';
import { readIdPhoto } from '../lib/crm/id-photo-api';

// Vymyslený doklad „VZOREC“, nie skutočná osoba.
const SAMPLE = { is_id_card: true, given_names: 'Jozef Vzorec', surname: 'Vzorový', birth_date: '1980-02-29', address: 'Vzorová ulica 1, 034 01 Ružomberok' };
const TODAY = new Date('2026-12-24T12:00:00Z');

describe('čítanie občianskeho z fotky: kontrola odpovede', () => {
  it('prijme meno, adresu a dátum narodenia', () => {
    expect(sanitizeIdDraft(SAMPLE, TODAY)).toEqual({ full_name: 'Jozef Vzorec Vzorový', address: 'Vzorová ulica 1, 034 01 Ružomberok', birth_date: '1980-02-29' });
  });
  it('nie je občiansky preukaz → null', () => {
    expect(sanitizeIdDraft({ is_id_card: false, surname: 'X' }, TODAY)).toBeNull();
    expect(sanitizeIdDraft({ surname: 'X' }, TODAY)).toBeNull();
    expect(sanitizeIdDraft('x', TODAY)).toBeNull();
  });
  it('rodné číslo a číslo dokladu sa nikdy nepropaguje, ani keď ho model vráti', () => {
    const d = sanitizeIdDraft({ ...SAMPLE, address: 'Vzorová 1, 800101/1234, EA123456', surname: 'Vzorový 800101/1234', rodne_cislo: '800101/1234', id_number: 'EA123456' }, TODAY)!;
    expect(JSON.stringify(d)).not.toMatch(/800101|1234|rodne|id_number/);
    expect(Object.keys(d).sort()).toEqual(['address', 'birth_date', 'full_name']);
  });
  it('neplatný alebo budúci dátum sa zahodí', () => {
    expect(parseBirthDate('1981-02-29', TODAY)).toBeNull();
    expect(parseBirthDate('2030-01-01', TODAY)).toBeNull();
    expect(parseBirthDate('1850-01-01', TODAY)).toBeNull();
    expect(parseBirthDate('5. 3. 1975', TODAY)).toBe('1975-03-05');
    expect(sanitizeIdDraft({ ...SAMPLE, birth_date: 'nejaký text' }, TODAY)?.birth_date).toBeUndefined();
  });
  it('typ obrázka sa pozná podľa obsahu', () => {
    expect(detectImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]))?.mime).toBe('image/jpeg');
    expect(detectImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))?.mime).toBe('image/png');
    expect(detectImage(new TextEncoder().encode('<svg onload=alert(1)>'))).toBeNull();
    expect(detectImage(new TextEncoder().encode('%PDF-1.7 xxxxxx'))).toBeNull();
  });
  it('zadanie pre model nežiada rodné číslo ani číslo dokladu', () => {
    expect(Object.keys(ID_PHOTO_TOOL.input_schema.properties).sort()).toEqual(['address', 'birth_date', 'given_names', 'is_id_card', 'surname']);
  });
});

describe('čítanie občianskeho z fotky: volanie služby', () => {
  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
  it('pošle fotku ako obrázok a vráti skontrolované údaje', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ content: [{ type: 'tool_use', name: 'fill_client', input: SAMPLE }] }), { status: 200 }));
    const out = await readIdPhoto(bytes, 'image/jpeg', 'k', f as unknown as typeof fetch);
    expect(out?.full_name).toBe('Jozef Vzorec Vzorový');
    const call = f.mock.calls[0] as unknown as [string, { body: string; headers: Record<string, string> }];
    expect(call[0]).toBe('https://api.anthropic.com/v1/messages');
    const sent = JSON.parse(call[1].body);
    expect(sent.messages[0].content[0]).toMatchObject({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg' } });
    expect(sent.tool_choice).toEqual({ type: 'tool', name: 'fill_client' });
  });
  it('chyba služby neprezradí fotku ani údaje', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ error: { type: 'overloaded_error', message: 'busy' } }), { status: 529 }));
    await expect(readIdPhoto(bytes, 'image/jpeg', 'k', f as unknown as typeof fetch)).rejects.toThrow(/^extract 529 overloaded_error/);
  });
});
