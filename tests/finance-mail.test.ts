import { describe, expect, it } from 'vitest';
import { buildFinanceMail, financeLink } from '../lib/crm/finance-mail';

const d = {
  mandateId: 'abc', title: 'Byt Ružomberok', propertyType: 'Byt', address: 'Hrabovská 1', areaM2: 62, askingPrice: 120000,
  branch: 'Ružomberok', brokerName: 'Ján <b>', brokerPhone: null, clientName: 'Jana Nováková', clientPhone: '0900 111 222', clientEmail: 'jana@example.sk',
};

describe('e-mail Financiám', () => {
  it('odkaz vedie na detail financovania', () => {
    expect(financeLink('https://rozia.najbyvanie.sk/', 'abc')).toBe('https://rozia.najbyvanie.sk/crm/financovanie/abc/');
  });
  it('obsahuje nehnuteľnosť, klienta a odkaz; html je escapované', () => {
    const m = buildFinanceMail(d, 'https://x.sk');
    expect(m.text).toContain('Hrabovská 1');
    expect(m.text).toContain('jana@example.sk');
    expect(m.text).toContain('https://x.sk/crm/financovanie/abc/');
    expect(m.html).toContain('Ján &lt;b&gt;');
    expect(m.html).not.toContain('<b>');
  });
  it('prázdne polia sa vynechajú', () => {
    const m = buildFinanceMail({ ...d, clientPhone: null, areaM2: null }, 'https://x.sk');
    expect(m.text).not.toContain('Telefón klienta');
    expect(m.text).not.toContain('Rozloha');
  });
});
