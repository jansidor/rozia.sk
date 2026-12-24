import { describe, expect, it } from 'vitest';
import { buildPitch, estimateText, parsePitchOptions, PITCH_STEPS } from '../lib/crm/pitch';
import { STEP_COUNT } from '../lib/crm/deal';

const base = { propertyLabel: 'Byt', locality: 'Ružomberok', address: 'Ukážková 1', areaM2: 62.5, estimateLow: 140000, estimateHigh: 155000, broker: { name: 'Ukážkový Maklér', phone: null, email: 'x@example.sk' }, options: { intro: '', experience: '', terms: '' }, date: new Date('2026-12-24T10:00:00Z') };

describe('podklad na získanie náboru', () => {
  it('má toľko krokov ako obchod v Rozii', () => expect(PITCH_STEPS).toHaveLength(STEP_COUNT));
  it('odhad je rozsah a vždy označený ako orientačný', () => {
    const d = buildPitch(base);
    expect(d.estimate?.text).toBe('140 000 € až 155 000 €');
    expect(d.estimate?.note).toContain('orientačný');
  });
  it('prehodené hranice sa opravia, chýbajúci odhad sa vynechá', () => {
    expect(estimateText(155000, 140000)).toBe('140 000 € až 155 000 €');
    expect(estimateText(null, null)).toBeNull();
    expect(buildPitch({ ...base, estimateLow: null, estimateHigh: null }).estimate).toBeNull();
  });
  it('nevymýšľa údaje o makléroví: bez vstupu len meno a e-mail', () => {
    const d = buildPitch(base);
    expect(d.broker.intro).toBe('');
    expect(d.broker.phone).toBeNull();
    expect(d.broker.experience).toBe('');
    expect(d.terms).toBe('');
  });
  it('texty z adresy sa očistia a skrátia', () => {
    const o = parsePitchOptions({ predstavenie: '<b>Ahoj</b>\u0007' + 'a'.repeat(900), prax: ['jeden', 'dva'] });
    expect(o.intro).not.toMatch(/[<>\u0007]/);
    expect(o.intro.length).toBe(700);
    expect(o.experience).toBe('jeden');
  });
});
