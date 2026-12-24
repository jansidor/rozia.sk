import { describe, expect, it } from 'vitest';
import { buildDraft, DRAFT_TTL_MS, draftKey, isDraftKeyOf, isSettled, isStorable, markLost, parseDraft, shouldOffer } from '@/lib/crm/form-draft';

describe('koncepty formulárov', () => {
  it('citlivé polia a súbory sa neukladajú', () => {
    for (const n of ['rodne_cislo', 'birth_no', 'cislo_dokladu', 'id_number', 'iban', 'password', 'passport_no', 'token']) expect(isStorable(n, 'text'), n).toBe(false);
    expect(isStorable('full_name', 'text')).toBe(true);
    expect(isStorable('phone', 'tel')).toBe(true);
    expect(isStorable('address', 'text')).toBe(true);
    expect(isStorable('x', 'file')).toBe(false);
    expect(isStorable('id', 'hidden')).toBe(false);
    expect(isStorable('note', 'text', true)).toBe(false);
  });
  it('kľúč patrí používateľovi', () => {
    expect(isDraftKeyOf(draftKey('u1', 'f'), 'u1')).toBe(true);
    expect(isDraftKeyOf(draftKey('u1', 'f'), 'u2')).toBe(false);
  });
  it('prázdny formulár koncept nevytvorí', () => {
    expect(buildDraft({ a: [' '], b: [''] }, 1)).toBeNull();
    expect(buildDraft({ a: ['x'] }, 1)?.values.a).toEqual(['x']);
  });
  it('koncept po TTL zaniká', () => {
    const raw = JSON.stringify(buildDraft({ a: ['x'] }, 1000));
    expect(parseDraft(raw, 1000 + DRAFT_TTL_MS - 1)).not.toBeNull();
    expect(parseDraft(raw, 1000 + DRAFT_TTL_MS + 1)).toBeNull();
    expect(parseDraft('{zle', 1)).toBeNull();
    expect(parseDraft(null, 1)).toBeNull();
  });
  it('odoslaný koncept sa ponúkne len po chybe alebo vypršaní relácie', () => {
    const open = buildDraft({ a: ['x'] }, 1000)!;
    const sent = buildDraft({ a: ['x'] }, 1000, 1001)!;
    expect(shouldOffer(open, false)).toBe(true);
    expect(shouldOffer(sent, false)).toBe(false);
    expect(shouldOffer(sent, true)).toBe(true);
    expect(isSettled(sent)).toBe(true);
    const lost = JSON.parse(markLost(JSON.stringify(sent), 2000)!);
    expect(shouldOffer(lost, false)).toBe(true);
    expect(isSettled(lost)).toBe(false);
    expect(markLost(JSON.stringify(open), 2000)).toBeNull();
  });
});
