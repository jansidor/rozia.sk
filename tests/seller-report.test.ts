import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
import { buildSellerReport, stripContacts, visitNotes } from '../lib/crm/seller-report';

const base = { clientName: 'Anna Nováková', brokerName: 'Peter Maklér', title: '3-izbový byt', address: 'Ružomberok', askingPrice: 145000, listedSince: '2026-12-01T10:00:00Z', now: new Date('2026-12-24T10:00:00Z') };

describe('správa pre predávajúceho', () => {
  it('spočíta len obhliadky a vynechá kontakty záujemcov', () => {
    const notes = [
      { body: 'Poznámka: zavolať', created_at: '2026-12-05T10:00:00Z' },
      { body: 'Obhliadka: Páčila sa kuchyňa, volať +421 951 161 561 alebo a@b.sk.', created_at: '2026-12-10T10:00:00Z' },
      { body: 'Obhliadka: Chcú ešte druhú obhliadku.', created_at: '2026-12-12T10:00:00Z' },
    ];
    expect(visitNotes(notes)).toHaveLength(2);
    const r = buildSellerReport({ ...base, notes, tasks: [{ title: 'Poslať ponuku', due_date: '2026-12-28' }] });
    expect(r.text).toContain('Počet obhliadok: 2.');
    expect(r.text).toContain('23 dní');
    expect(r.text).toContain('145 000 €');
    expect(r.text).toContain('Poslať ponuku');
    expect(r.text).not.toMatch(/@|\+421|zavolať/);
  });
  it('bez obhliadok a úloh má zmysluplný text', () => {
    const r = buildSellerReport({ ...base, clientName: null, notes: [], tasks: [] });
    expect(r.text).toContain('Zatiaľ sme nerobili žiadnu obhliadku.');
    expect(r.text).toContain('Pokračujeme v inzercii');
    expect(r.text.startsWith('Dobrý deň,\n')).toBe(true);
  });
  it('stripContacts vyhodí e-mail aj číslo', () => {
    expect(stripContacts('a@b.sk 0905 123 456 ok')).toBe('ok');
  });
});
