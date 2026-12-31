import 'server-only';
import sharp from 'sharp';

/** Fotky dokladov z mobilu majú 3 až 8 MB; úložisko Free plánu má 1 GB. Nad tento prah sa JPG zmenší, PDF, Word a PNG ostávajú nezmenené. */
export const SHRINK_OVER_BYTES = 1_500_000;
/** Dlhšia strana 2400 px (A4 pri cca 290 dpi): text dokladu ostáva čitateľný. */
export const SHRINK_MAX_SIDE = 2400;

/** Zmenší JPG doklad; pri chybe, malom súbore alebo ak by výsledok nebol menší vráti pôvodné bajty. Zachová otočenie podľa EXIF, údaje EXIF (poloha) zahodí. */
export async function shrinkJpeg(bytes: Uint8Array): Promise<Uint8Array> {
  if (bytes.length <= SHRINK_OVER_BYTES) return bytes;
  try {
    const out = await sharp(bytes, { limitInputPixels: 100_000_000 })
      .rotate()
      .resize(SHRINK_MAX_SIDE, SHRINK_MAX_SIDE, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 85, mozjpeg: true })
      .toBuffer();
    return out.length < bytes.length ? new Uint8Array(out) : bytes;
  } catch {
    return bytes;
  }
}
