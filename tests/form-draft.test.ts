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
  it('odoslaný koncept sa ponúkne po chybe, vypršaní relácie alebo prerušenom odoslaní', () => {
    const open = buildDraft({ a: ['x'] }, 1000)!;
    const sent = buildDraft({ a: ['x'] }, 1000, 1001, '/crm/dopyty/novy/')!;
    const away = { path: '/crm/dopyty/', failed: false, ok: false };
    const same = { path: '/crm/dopyty/novy/', failed: false, ok: false };
    expect(shouldOffer(open, away)).toBe(true);
    expect(shouldOffer(sent, away)).toBe(false);
    expect(isSettled(sent, away)).toBe(true);
    expect(shouldOffer(sent, { ...away, failed: true })).toBe(true);
    expect(shouldOffer(sent, same)).toBe(true);
    expect(isSettled(sent, same)).toBe(false);
    expect(shouldOffer(sent, { ...same, ok: true })).toBe(false);
    const lost = JSON.parse(markLost(JSON.stringify(sent), 2000)!);
    expect(shouldOffer(lost, away)).toBe(true);
    expect(isSettled(lost, away)).toBe(false);
    expect(markLost(JSON.stringify(open), 2000)).toBeNull();
  });
});
