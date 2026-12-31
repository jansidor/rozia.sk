import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('next/server', () => ({ NextResponse: {} }));

describe('parseEuro: sumy z formulára zmluvy', () => {
  it.each([
    ['3000', 3000], ['3 000,50', 3000.5], ['125.000', 125000], ['125,000', 125000], ['1.250.000,50', 1250000.5], ['1,250,000', 1250000],
    ['1 250 000', 1250000], ['89.5', 89.5], ['89,5', 89.5], ['1.234,5', 1234.5], ['0,5', 0.5],
  ])('%s → %s', async (raw, want) => {
    const { parseEuro } = await import('@/lib/crm/doc-route');
    expect(parseEuro(raw)).toBe(want);
  });
  it('neplatné a nulové dá null', async () => {
    const { parseEuro } = await import('@/lib/crm/doc-route');
    for (const raw of ['', null, 'abc', '-5', '0', '12 EUR']) expect(parseEuro(raw as string | null)).toBeNull();
  });
});

describe('parseArea: výmera nie je suma', () => {
  it.each([['58,125', 58.125], ['58.5', 58.5], ['1 250', 1250], ['62', 62], ['0,5', 0.5]])('%s → %s', async (raw, want) => {
    const { parseArea } = await import('@/lib/crm/doc-route');
    expect(parseArea(raw)).toBe(want);
  });
  it('neplatné dá null', async () => {
    const { parseArea } = await import('@/lib/crm/doc-route');
    for (const raw of ['', null, 'abc', '-5', '0', '1.2.3']) expect(parseArea(raw as string | null)).toBeNull();
  });
});
