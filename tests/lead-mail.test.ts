import { describe, expect, it } from 'vitest';
import { ACK_KINDS, buildLeadAck, greeting, sendLeadAck } from '../lib/lead-mail';

describe('potvrdenie dopytu klientovi', () => {
  it('oslovenie ošetrí zlé mená', () => {
    expect(greeting('Jana Nováková')).toBe('Dobrý deň, Jana Nováková,');
    expect(greeting('  ')).toBe('Dobrý deň,');
    expect(greeting('x'.repeat(61))).toBe('Dobrý deň,');
    expect(greeting('A<b>\nB')).not.toMatch(/[<>\n]/);
  });
  it('text neobsahuje sľub času ani osobné údaje a html je escapované', () => {
    const m = buildLeadAck('<script>alert(1)</script>');
    expect(m.subject).toBe('Prijali sme vašu správu');
    expect(m.html).not.toContain('<script>');
    expect(m.text).not.toMatch(/\d+\s*(hodín|h\b)/);
    expect(m.text).toContain('odpovedzte na tento e-mail');
    expect(m.text).not.toContain('@');
  });
  it('posiela sa len pre kontakt a dopyt', () => {
    expect(ACK_KINDS).toEqual(['kontakt', 'dopyt']);
  });
  it('bez kľúča, e-mailu alebo súhlasu sa nič neodošle', async () => {
    delete process.env.RESEND_API_KEY;
    expect(await sendLeadAck({ kind: 'kontakt', name: 'A', email: 'a@b.sk', gdpr: true })).toBe(false);
    process.env.RESEND_API_KEY = 'x';
    expect(await sendLeadAck({ kind: 'kariera', name: 'A', email: 'a@b.sk', gdpr: true })).toBe(false);
    expect(await sendLeadAck({ kind: 'kontakt', name: 'A', email: null, gdpr: true })).toBe(false);
    expect(await sendLeadAck({ kind: 'kontakt', name: 'A', email: 'a@b.sk', gdpr: false })).toBe(false);
    delete process.env.RESEND_API_KEY;
  });
});
