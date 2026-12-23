import { describe, expect, it } from 'vitest';

describe('stalledDeals', () => {
  it('vráti len stojace obchody od najdlhšie stojaceho', async () => {
    const { stalledDeals } = await import('@/lib/crm/pipeline');
    const now = new Date('2026-12-23T10:00:00Z');
    const rows = [
      { id: 'a', title: 'A', deal_step_at: '2026-12-20T00:00:00Z', updated_at: '2026-12-20T00:00:00Z' },
      { id: 'b', title: 'B', deal_step_at: null, updated_at: '2026-11-01T00:00:00Z' },
      { id: 'c', title: 'C', deal_step_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-22T00:00:00Z' },
    ];
    expect(stalledDeals(rows, now).map((r) => r.id)).toEqual(['b', 'c']);
  });
});
