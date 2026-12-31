import { describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';

vi.mock('server-only', () => ({}));
const { shrinkJpeg, SHRINK_MAX_SIDE } = await import('../lib/crm/shrink-image');

async function noisyJpeg(w: number, h: number): Promise<Uint8Array> {
  const raw = Buffer.alloc(w * h * 3);
  for (let i = 0; i < raw.length; i++) raw[i] = (i * 2654435761) >>> 24;
  return new Uint8Array(await sharp(raw, { raw: { width: w, height: h, channels: 3 } }).jpeg({ quality: 95 }).toBuffer());
}

describe('zmenšenie JPG dokladu', () => {
  it('veľkú fotku zmenší na 2400 px a súbor je menší', async () => {
    const big = await noisyJpeg(3600, 2700);
    expect(big.length).toBeGreaterThan(1_500_000);
    const out = await shrinkJpeg(big);
    expect(out.length).toBeLessThan(big.length);
    const meta = await sharp(out).metadata();
    expect(meta.format).toBe('jpeg');
    expect(Math.max(meta.width ?? 0, meta.height ?? 0)).toBe(SHRINK_MAX_SIDE);
  }, 30_000);
  it('malý súbor nechá nezmenený', async () => {
    const small = await noisyJpeg(200, 150);
    expect(await shrinkJpeg(small)).toBe(small);
  });
  it('poškodený súbor vráti nezmenený', async () => {
    const junk = new Uint8Array(2_000_000).fill(7);
    expect(await shrinkJpeg(junk)).toBe(junk);
  });
});
