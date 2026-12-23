import { describe, expect, it } from 'vitest';
import { buildLegalMail, deadlineLines, legalLink } from '@/lib/crm/legal-mail';
import { inquirySources, parseInquirySource } from '@/lib/crm/inquiry-sources';

const base = { requestId: 'r1', mandateTitle: 'Byt Ružomberok', kind: 'kupna' as const, instructions: 'Hypotéka, banka chce doložku', brokerName: 'Ján Maklér' };

describe('e-mail právnikovi', () => {
  it('uvedie druh zmluvy, pokyny a termíny podľa dátumu', () => {
    const m = buildLegalMail({ ...base, deadlines: [{ kind: 'kupna', due_date: '2027-01-15', label: null }, { kind: 'rezervacia', due_date: '2027-01-05', label: null }] }, 'https://x.sk/');
    expect(m.subject).toContain('Kúpna zmluva');
    expect(m.text).toContain('Hypotéka, banka chce doložku');
    expect(m.text.indexOf('5. 1. 2027')).toBeLessThan(m.text.indexOf('15. 1. 2027'));
    expect(m.text).toContain('https://x.sk/crm/pravnik/r1/');
  });
  it('bez termínu to povie a text v html escapuje', () => {
    const m = buildLegalMail({ ...base, instructions: '<b>x</b>', deadlines: [] }, 'https://x.sk');
    expect(m.text).toContain('Termín nie je zadaný');
    expect(m.html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(m.html).not.toContain('<b>x</b>');
  });
  it('vlastný popis termínu a odkaz', () => {
    expect(deadlineLines([{ kind: 'ine', due_date: '2027-02-01', label: 'Podpis u notára' }])).toEqual(['Podpis u notára: 1. 2. 2027']);
    expect(legalLink('https://x.sk//', 'a')).toBe('https://x.sk/crm/pravnik/a/');
  });
});

describe('zdroje dopytov', () => {
  it('maklér nevidí Z webu, neplatný zdroj je Všetky', () => {
    expect(inquirySources(false).map((s) => s.value)).toEqual(['vsetky', 'crm', 'nacenime']);
    expect(inquirySources(true).map((s) => s.value)).toContain('web');
    expect(parseInquirySource('web', false)).toBe('vsetky');
    expect(parseInquirySource('nacenime', false)).toBe('nacenime');
    expect(parseInquirySource('x', true)).toBe('vsetky');
  });
});
