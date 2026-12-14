import { describe, expect, it } from 'vitest';
import { WORKSHEETS } from '../lib/crm/worksheets';
import { describeFields, detectAudio, extractionPrompt, redactPersonalNumbers, sanitizeExtraction } from '../lib/crm/voice';

describe('redactPersonalNumbers', () => {
  it('zmaže rodné číslo aj dlhý rad číslic, ostatné čísla nechá', () => {
    expect(redactPersonalNumbers('RČ 800101/1234, byt 3 izbový, 65 m2')).toBe('RČ [rodné číslo vymazané], byt 3 izbový, 65 m2');
    expect(redactPersonalNumbers('účet 1234567890 a cena 120 000 eur')).toBe('účet [číslo vymazané] a cena 120 000 eur');
  });
});

describe('detectAudio', () => {
  it('pozná webm, ogg, mp3, m4a a wav; odmietne ostatné', () => {
    expect(detectAudio(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 0]))?.ext).toBe('webm');
    expect(detectAudio(new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0, 0]))?.ext).toBe('ogg');
    expect(detectAudio(new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0]))?.ext).toBe('mp3');
    expect(detectAudio(new Uint8Array([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0, 0]))?.ext).toBe('m4a');
    expect(detectAudio(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x41, 0x56, 0x45, 0]))?.ext).toBe('wav');
    expect(detectAudio(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0]))).toBeNull();
    expect(detectAudio(new Uint8Array())).toBeNull();
  });
});

describe('sanitizeExtraction (byty)', () => {
  const fields = WORKSHEETS.byty.sections.flatMap((s) => s.fields);
  const one = fields.find((f) => f.type === 'one' && f.options.length > 1)!;
  const num = fields.find((f) => f.type === 'number' && f.integer)!;
  it('prepustí len známe kľúče, povolené možnosti a čísla', () => {
    if (one.type !== 'one') throw new Error('očakávaná voľba');
    const out = sanitizeExtraction('byty', {
      [one.k]: one.options[0], [num.k]: '3', mesto: 'Ružomberok\u0000', neexistuje: 'x', __proto__: 'x', constructor: 'x', 'plocha': '65,5 m2',
    });
    expect(out[one.k]).toBe(one.options[0]);
    expect(out[num.k]).toBe('3');
    expect(out.mesto).toBe('Ružomberok');
    expect('neexistuje' in out).toBe(false);
    expect('plocha' in out).toBe(false);
  });
  it('dispozícia bytu: izby, poschodie, z poschodí a číslo domu prejdú', () => {
    const out = sanitizeExtraction('byty', { ulica: 'Skotaviatora', cislo: '12', izby: '3', poschodie: 4, poschodi: '8', vytah: 'áno' });
    expect(out).toMatchObject({ ulica: 'Skotaviatora', cislo: '12', izby: '3', poschodie: '4', poschodi: '8', vytah: 'áno' });
  });
  it('nepovolená možnosť, záporné alebo nečíselné číslo a nesprávny typ sa zahodia', () => {
    if (one.type !== 'one') throw new Error('očakávaná voľba');
    const out = sanitizeExtraction('byty', { [one.k]: 'hocičo', [num.k]: -4, mesto: { a: 1 }, ulica: ['x'] });
    expect(out).toEqual({});
  });
  it('vymaže rodné číslo z textu a obmedzí dĺžku', () => {
    const out = sanitizeExtraction('byty', { mesto: 'RČ 800101/1234 a ' + 'x'.repeat(500) });
    expect(String(out.mesto)).not.toMatch(/800101/);
    expect(String(out.mesto).length).toBeLessThanOrEqual(200);
  });
  it('nesmie padnúť na nesprávnom vstupe', () => {
    for (const bad of [null, undefined, 'x', 5, [], [1]]) expect(sanitizeExtraction('byty', bad)).toEqual({});
  });
});

describe('zadanie pre model', () => {
  it('obsahuje polia listu a prepis v značkách', () => {
    const p = extractionPrompt('byty', 'Je to trojizbový byt.');
    expect(p).toContain('<prepis>\nJe to trojizbový byt.\n</prepis>');
    expect(describeFields('byty').split('\n').length).toBeGreaterThan(10);
  });
});

describe('sanitizeNewMandate', () => {
  it('prepustí typ, transakciu, klienta a kataster, zahodí neznáme a zlé hodnoty', async () => {
    const { sanitizeNewMandate } = await import('../lib/crm/voice');
    expect(sanitizeNewMandate({
      property_type: 'byty', transaction: 'prenajom', full_name: 'Ján Vzorový', phone: '+421 900 123 456', email: 'JAN@Example.sk',
      address: 'Hlavná 5, Ružomberok', lv_no: '1234', parcel_no: '56/2', area_m2: '65,5', hack: 'x',
    })).toEqual({
      property_type: 'byty', transaction: 'prenajom', full_name: 'Ján Vzorový', phone: '+421 900 123 456', email: 'jan@example.sk',
      address: 'Hlavná 5, Ružomberok', lv_no: '1234', parcel_no: '56/2', area_m2: '65.5',
    });
    expect(sanitizeNewMandate({ property_type: 'auto', transaction: 'kúpa', email: 'nie', phone: '12', area_m2: -5 })).toEqual({});
    expect(sanitizeNewMandate({ full_name: 'RČ 800101/1234' }).full_name).not.toMatch(/800101/);
    for (const bad of [null, 'x', 5, []]) expect(sanitizeNewMandate(bad)).toEqual({});
  });
});
