import { describe, expect, it } from 'vitest';
import { CHANNELS, authorLabel, isChannel } from '@/lib/crm/channels';
import { safeBack } from '@/lib/crm/legal-paths';

describe('komunikačné kanály', () => {
  it('rozpozná len tri kanály', () => {
    expect(CHANNELS.map((c) => c.value)).toEqual(['manazer', 'pravnik', 'uctovnik']);
    expect(isChannel('pravnik')).toBe(true);
    expect(isChannel('iny')).toBe(false);
  });
  it('označenie autora', () => {
    expect(authorLabel({ author_name: 'Jana', author_role: 'lawyer', mine: false })).toBe('Jana (právnik)');
    expect(authorLabel({ author_name: 'Jana', author_role: 'lawyer', mine: true })).toBe('Vy');
    expect(authorLabel({ author_name: 'Bývalý používateľ', author_role: '', mine: false })).toBe('Bývalý používateľ');
  });
  it('návrat po odoslaní len na povolené stránky', () => {
    const id = '00000000-0000-0000-0000-00000066e001';
    expect(safeBack(`/crm/nabory/${id}/?zalozka=komunikacia`, '/crm/')).toBe(`/crm/nabory/${id}/?zalozka=komunikacia`);
    expect(safeBack(`/crm/financovanie/${id}/`, '/crm/')).toBe(`/crm/financovanie/${id}/`);
    expect(safeBack('https://zly.example/', '/crm/')).toBe('/crm/');
    expect(safeBack(`/crm/nabory/${id}/?zalozka=iny`, '/crm/')).toBe('/crm/');
  });
});
