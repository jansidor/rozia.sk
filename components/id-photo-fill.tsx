'use client';

import { useState } from 'react';
import { Camera, Loader2 } from 'lucide-react';

const FIELDS = [
  { key: 'full_name', label: 'Meno' },
  { key: 'address', label: 'Adresa' },
  { key: 'birth_date', label: 'Dátum narodenia' },
] as const;

/** Zmenší fotku na max. 1600 px a prekóduje ju na JPEG (zahodí EXIF vrátane polohy); originál nikam nejde. */
export async function shrinkPhoto(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale);
  canvas.getContext('2d')?.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.85));
  if (!blob) throw new Error('shrink');
  return blob;
}

/**
 * Vyplnenie polí formulára klienta z fotky občianskeho preukazu. Fotka sa pred odoslaním zmenší, na serveri sa neukladá
 * a neloguje. Údaje len predvyplnia polia (podľa id) a maklér ich skontroluje a uloží sám tlačidlom formulára.
 */
export function IdPhotoFill() {
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [filled, setFilled] = useState<{ label: string; was: string }[]>([]);

  async function run(file: File | undefined) {
    if (!file) return;
    if (!consent) { setError('Potvrďte, že klient so spracovaním fotky súhlasil.'); return; }
    setError(''); setFilled([]); setBusy(true);
    try {
      const body = new FormData();
      body.set('photo', await shrinkPhoto(file), 'doklad.jpg');
      body.set('consent', '1');
      const res = await fetch('/crm/klienti/precitat-doklad/', { method: 'POST', body });
      const data = (await res.json().catch(() => null)) as { values?: Record<string, string>; error?: string } | null;
      if (!res.ok || !data?.values) { setError(data?.error ?? 'Čítanie z fotky sa nepodarilo.'); return; }
      const done: { label: string; was: string }[] = [];
      for (const f of FIELDS) {
        const v = data.values[f.key];
        const input = document.getElementById(f.key) as HTMLInputElement | null;
        if (!v || !input) continue;
        done.push({ label: f.label, was: input.value && input.value !== v ? input.value : '' });
        input.value = v;
      }
      setFilled(done);
    } catch {
      setError('Fotku sa nepodarilo spracovať. Skúste inú.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset className="space-y-3 rounded-2xl bg-green-50 p-4 ring-1 ring-subtle">
      <legend className="px-1 font-semibold">Vyplniť z fotky občianskeho preukazu</legend>
      <label className="flex cursor-pointer items-start gap-3">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1 size-5" />
        <span>Klient súhlasil, aby sa fotka jeho občianskeho preukazu odoslala na prečítanie externej službe AI (Anthropic). Fotka sa neukladá a rodné číslo sa nečíta. Údaje po prečítaní skontrolujte.</span>
      </label>
      <label className={'inline-flex min-h-11 items-center gap-2 rounded-xl border-2 border-green-950 bg-white px-5 font-semibold ' + (consent && !busy ? 'cursor-pointer' : 'cursor-not-allowed opacity-60')}>
        {busy ? <Loader2 aria-hidden className="size-5 animate-spin" /> : <Camera aria-hidden className="size-5" />} {busy ? 'Čítam fotku…' : 'Odfotiť alebo vybrať fotku'}
        <input type="file" accept="image/*" capture="environment" className="sr-only" disabled={!consent || busy}
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void run(f); }} />
      </label>
      {error && <p role="alert" className="rounded-xl border border-danger bg-danger-bg px-4 py-3 font-medium text-danger">{error}</p>}
      {filled.length > 0 && (
        <div role="status" className="rounded-xl bg-white px-4 py-3">
          <p className="font-semibold">Predvyplnené: {filled.map((f) => f.label).join(', ')}. Skontrolujte a uložte tlačidlom nižšie.</p>
          {filled.filter((f) => f.was).map((f) => <p key={f.label} className="text-muted">{f.label}: pôvodne „{f.was}“ je prepísané.</p>)}
        </div>
      )}
    </fieldset>
  );
}
