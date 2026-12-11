import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const { extractFields, transcribe } = await import('../lib/crm/voice-api');

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

describe('transcribe', () => {
  it('pošle slovenčinu a vymaže rodné číslo z prepisu', async () => {
    const f = vi.fn(async (_u: unknown, init?: RequestInit) => {
      const body = init?.body as FormData;
      expect(body.get('language')).toBe('sk');
      expect((init?.headers as Record<string, string>).authorization).toBe('Bearer k');
      return ok({ text: 'Majiteľ má rodné číslo 800101/1234 a byt 3+1.' });
    });
    const text = await transcribe(new Uint8Array([1, 2, 3]), 'webm', 'audio/webm', 'k', f as unknown as typeof fetch);
    expect(text).toBe('Majiteľ má rodné číslo [rodné číslo vymazané] a byt 3+1.');
  });
  it('chyba služby vyhodí výnimku', async () => {
    await expect(transcribe(new Uint8Array([1]), 'webm', 'audio/webm', 'k', (async () => new Response('x', { status: 500 })) as unknown as typeof fetch)).rejects.toThrow();
  });
});

describe('extractFields', () => {
  it('zahodí všetko, čo nie je známe pole alebo povolená možnosť', async () => {
    const f = async () => ok({ content: [{ type: 'tool_use', name: 'fill_worksheet', input: { values: { mesto: 'Ružomberok', hack: 'x', izby: '3', vytah: 'možno' } } }] });
    const out = await extractFields('byty', 'text', 'k', f as unknown as typeof fetch);
    expect(out).toEqual({ mesto: 'Ružomberok', izby: '3' });
  });
  it('odpoveď bez nástroja dá prázdny návrh', async () => {
    expect(await extractFields('byty', 'text', 'k', (async () => ok({ content: [{ type: 'text', text: 'ahoj' }] })) as unknown as typeof fetch)).toEqual({});
  });
});

describe('extractNewMandate', () => {
  it('vráti len povolené polia formulára', async () => {
    const { extractNewMandate } = await import('../lib/crm/voice-api');
    const f = async () => ok({ content: [{ type: 'tool_use', name: 'fill_mandate', input: { values: { property_type: 'domy', full_name: 'Eva', evil: 1 } } }] });
    expect(await extractNewMandate('text', 'k', f as unknown as typeof fetch)).toEqual({ property_type: 'domy', full_name: 'Eva' });
  });
});
