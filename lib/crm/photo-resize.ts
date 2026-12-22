/** Zmenšenie fotky v prehliadači: 1920 px pre portály a 480 px náhľad. Šetrí úložisko a zmestí sa do limitu požiadavky (4,5 MB). */
export interface ResizedPhoto { full: Blob; thumb: Blob }

async function draw(img: ImageBitmap, max: number, quality: number): Promise<Blob> {
  const k = Math.min(1, max / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * k));
  canvas.height = Math.max(1, Math.round(img.height * k));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas');
  ctx.fillStyle = '#fff'; // priehľadné PNG by v JPEG malo čierne pozadie
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('toBlob'))), 'image/jpeg', quality));
}

/** Prekreslením sa z fotky odstráni aj poloha a ďalšie údaje EXIF. */
export async function resizePhoto(file: Blob): Promise<ResizedPhoto> {
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    return { full: await draw(img, 1920, 0.82), thumb: await draw(img, 480, 0.75) };
  } finally {
    img.close();
  }
}

/** Zmenší a nahrá jednu fotku. Vráti null alebo chybu po slovensky. */
export async function uploadPhoto(listingId: string, file: Blob, position?: number): Promise<string | null> {
  let r: ResizedPhoto;
  try {
    r = await resizePhoto(file);
  } catch {
    return 'Fotku sa nepodarilo otvoriť. Použite JPG alebo PNG.';
  }
  const body = new FormData();
  body.set('full', r.full, 'foto.jpg');
  body.set('thumb', r.thumb, 'nahlad.jpg');
  if (position != null) body.set('position', String(position));
  try {
    const res = await fetch(`/crm/inzeraty/${listingId}/foto/`, { method: 'POST', body });
    const json = (await res.json().catch(() => null)) as { error?: string } | null; // telo treba dočítať, inak spojenie ostane visieť
    if (res.ok) return null;
    return json?.error ?? 'Fotku sa nepodarilo uložiť.';
  } catch {
    return 'Fotku sa nepodarilo odoslať. Skontrolujte pripojenie.';
  }
}

/** Fotka používateľa: jedna veľkosť, najviac 512 px, JPEG (prekreslením sa zahodí EXIF). */
export async function resizeAvatar(file: Blob): Promise<Blob> {
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    return await draw(img, 512, 0.85);
  } finally {
    img.close();
  }
}
