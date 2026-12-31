import { describe, expect, it } from 'vitest';
import { fetchAll } from '../lib/crm/fetch-all';

/** Napodobní PostgREST s limitom 1 000 riadkov na požiadavku. */
const fake = (total: number, failAt = -1) => () => ({
  range: async (from: number, to: number) => {
    if (from === failAt) return { data: null, error: { message: 'boom' } };
    const n = Math.max(0, Math.min(to, total - 1, from + 999) - from + 1);
    return { data: Array.from({ length: n }, (_, i) => from + i), error: null };
  },
});

describe('fetchAll', () => {
  it('prečíta aj viac ako 1 000 riadkov', async () => {
    const r = await fetchAll<number>(fake(2500));
    expect(r.error).toBeNull();
    expect(r.data).toHaveLength(2500);
    expect(r.data[2499]).toBe(2499);
  });
  it('presne 1 000 riadkov nezacyklí a nič nestratí', async () => {
    expect((await fetchAll<number>(fake(1000))).data).toHaveLength(1000);
    expect((await fetchAll<number>(fake(0))).data).toHaveLength(0);
  });
  it('chybu vráti a nepredstiera úplný zoznam', async () => {
    const r = await fetchAll<number>(fake(3000, 1000));
    expect(r.error?.message).toBe('boom');
    expect(r.data).toHaveLength(1000);
  });
  it('zastaví sa na hornom limite', async () => {
    expect((await fetchAll<number>(fake(10_000), 3000)).data).toHaveLength(3000);
  });
});
