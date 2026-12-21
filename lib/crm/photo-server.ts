import 'server-only';
import sharp from 'sharp';

/** Zmenšenie fotky na serveri (denná kontrola ponuky). Rozmery a kvalita ako v prehliadači (photo-resize.ts), EXIF sa neprenáša. */
export async function resizeOnServer(bytes: Uint8Array): Promise<{ full: Uint8Array; thumb: Uint8Array } | null> {
  try {
    const draw = (max: number, quality: number) =>
      sharp(bytes, { limitInputPixels: 60_000_000 }).rotate().resize(max, max, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#fff' }).jpeg({ quality }).toBuffer();
    return { full: await draw(1920, 82), thumb: await draw(480, 75) };
  } catch {
    return null;
  }
}
