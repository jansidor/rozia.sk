import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
import { dueFromDays, sanitizeVisit, todayLine, visitPrompt, VISIT_SYSTEM } from '../lib/crm/visit';

describe('záznam z obhliadky', () => {
  it('očistí zhrnutie od kontaktov a čísel, dni len 0 až 60', () => {
    const v = sanitizeVisit({ summary: 'Páčila sa kuchyňa. Volať +421 951 161 561, a@b.sk, RČ 850101/1234.', next_step: 'Poslať\nponuku', next_days: 3 });
    expect(v.summary).not.toMatch(/@|\+421|850101/);
    expect(v.next_step).toBe('Poslať ponuku');
    expect(v.next_days).toBe('3');
    expect(sanitizeVisit({ summary: 'x', next_step: '', next_days: 500 }).next_days).toBe('0');
    expect(sanitizeVisit({ summary: 'x', next_step: '', next_days: 2.5 }).next_days).toBe('0');
  });
  it('zlý vstup nič nerozbije', () => {
    expect(sanitizeVisit(null)).toEqual({ summary: '', next_step: '', next_days: '0', client_message: '' });
    expect(sanitizeVisit({ summary: 'x'.repeat(5000) }).summary.length).toBe(1500);
  });
  it('správa klientovi sa očistí a skráti', () => {
    const v = sanitizeVisit({ summary: 'x', client_message: 'Dobrý deň, ďakujem. Volajte +421 951 161 561 alebo a@b.sk.' });
    expect(v.client_message).toBe('Dobrý deň, ďakujem. Volajte alebo');
    expect(sanitizeVisit({ summary: 'x', client_message: 'y'.repeat(2000) }).client_message.length).toBe(600);
    expect(VISIT_SYSTEM).toMatch(/správu klientovi/);
  });
  it('prompt nesie dnešný dátum a deň v týždni v čase Bratislavy', () => {
    const now = new Date('2026-12-22T07:30:00Z');
    expect(todayLine(now)).toContain('utorok 2026-12-22');
    expect(visitPrompt('poznámky', now)).toContain('<zaznam>\npoznámky\n</zaznam>');
    expect(todayLine(new Date('2026-12-22T23:30:00Z'))).toContain('streda 2026-12-23');
  });
  it('termín z počtu dní', () => {
    expect(dueFromDays('2026-12-22', '3')).toBe('2026-12-25');
    expect(dueFromDays('2026-12-30', '5')).toBe('2027-01-04');
    expect(dueFromDays('2026-12-22', '0')).toBe('');
  });
  it('prompt zakazuje vymýšľať a písať kontakty', () => {
    expect(VISIT_SYSTEM).toMatch(/Nič si nevymýšľaj/);
    expect(VISIT_SYSTEM).toMatch(/rodné čísla/);
  });
});

import { CALL_SYSTEM, CALL_TOOL } from '../lib/crm/call';
describe('záznam z hovoru', () => {
  it('prompt a nástroj majú rovnaký tvar ako pri obhliadke', () => {
    expect(CALL_SYSTEM).toMatch(/Nič si nevymýšľaj/);
    expect(CALL_SYSTEM).toMatch(/call_note/);
    expect(CALL_TOOL.input_schema.required).toEqual(['summary', 'next_step', 'next_days']);
  });
  it('summarizeVisit s call spec volá nástroj call_note', async () => {
    const { summarizeVisit } = await import('../lib/crm/visit-api');
    let sent: { tool_choice?: { name?: string }; system?: string } = {};
    const fake = (async (_u: string, init: { body: string }) => {
      sent = JSON.parse(init.body);
      return new Response(JSON.stringify({ content: [{ type: 'tool_use', name: 'call_note', input: { summary: 'Klient chce 2-izbový byt.', next_step: 'Poslať ponuky', next_days: 2 } }] }), { status: 200 });
    }) as unknown as typeof fetch;
    const v = await summarizeVisit('poznámky', 'k', fake, { system: CALL_SYSTEM, tool: CALL_TOOL });
    expect(sent.tool_choice?.name).toBe('call_note');
    expect(sent.system).toBe(CALL_SYSTEM);
    expect(v).toEqual({ summary: 'Klient chce 2-izbový byt.', next_step: 'Poslať ponuky', next_days: '2', client_message: '' });
  });
});
