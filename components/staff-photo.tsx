'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { buttonStyles } from '@/components/ui/button';
import { resizeAvatar } from '@/lib/crm/photo-resize';

/** Fotka používateľa: nahratie novej (zmenší sa v prehliadači) a zmazanie. */
export function StaffPhoto({ id, name, url, removeAction, back }: { id: string; name: string; url: string | null; removeAction: (data: FormData) => Promise<void>; back?: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('');

  async function upload(file: File) {
    setBusy(true); setError(null);
    try {
      const body = new FormData();
      body.set('id', id);
      body.set('photo', await resizeAvatar(file), 'foto.jpg');
      const res = await fetch('/crm/tim/foto/', { method: 'POST', body });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) setError(json?.error ?? 'Fotku sa nepodarilo uložiť.');
    } catch {
      setError('Fotku sa nepodarilo otvoriť. Použite JPG alebo PNG.');
    }
    setBusy(false);
    if (input.current) input.current.value = '';
    router.refresh();
  }

  return (
    <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
      {url
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={url} alt={`Fotka: ${name}`} className="size-24 rounded-full border border-subtle object-cover" />
        : <span aria-hidden className="grid size-24 place-items-center rounded-full bg-green-500 text-2xl font-bold text-green-950">{initials}</span>}
      <div>
        <div className="flex flex-wrap gap-3">
          <label className={`${buttonStyles({ variant: 'secondary' })} cursor-pointer focus-within:outline-2 focus-within:outline-offset-2 aria-disabled:opacity-60`} aria-disabled={busy}>
            {url ? 'Zmeniť fotku' : 'Nahrať fotku'}
            <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} className="sr-only"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); }} />
          </label>
          {url && (
            <form action={removeAction}>
              <input type="hidden" name="id" value={id} />
              {back && <input type="hidden" name="back" value={back} />}
              <button type="submit" className={buttonStyles({ variant: 'secondary' })}>Zmazať</button>
            </form>
          )}
        </div>
        <p role="status" className="mt-2 text-base text-muted">{busy ? 'Nahrávam…' : 'Formát JPG, PNG alebo WebP. Pred nahratím sa zmenší.'}</p>
        {error && <p role="alert" className="mt-1 text-base text-danger">{error}</p>}
      </div>
    </div>
  );
}
