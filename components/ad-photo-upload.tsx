'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { ImagePlus } from 'lucide-react';
import { buttonStyles } from '@/components/ui/button';
import { uploadPhoto } from '@/lib/crm/photo-resize';

/** Výber viacerých fotiek naraz; každá sa v prehliadači zmenší a nahrá samostatne v poradí, v akom boli vybrané. */
export function AdPhotoUpload({ id, free }: { id: string; free: number }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [errors, setErrors] = useState<string[]>([]);

  async function upload(files: File[]) {
    const list = files.slice(0, free);
    const failed: string[] = files.length > free ? [`Zmestí sa už len ${free} fotiek, zvyšné sa nenahrali.`] : [];
    setErrors([]);
    for (const [i, f] of list.entries()) {
      setProgress({ done: i, total: list.length });
      const error = await uploadPhoto(id, f);
      if (error) failed.push(`${f.name}: ${error}`);
    }
    setProgress(null);
    setErrors(failed);
    if (input.current) input.current.value = '';
    router.refresh();
  }

  return (
    <div className="mt-4">
      <label className={`${buttonStyles({ variant: 'secondary' })} cursor-pointer focus-within:outline-2 focus-within:outline-offset-2 aria-disabled:opacity-60`} aria-disabled={progress !== null || free <= 0}>
        <ImagePlus aria-hidden className="size-5" /> Pridať fotky
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={progress !== null || free <= 0} className="sr-only"
          onChange={(e) => { const files = [...(e.target.files ?? [])]; if (files.length > 0) void upload(files); }} />
      </label>
      <p role="status" className="mt-2 text-base text-muted">
        {progress ? `Nahrávam fotku ${progress.done + 1} z ${progress.total}…` : free <= 0 ? 'Inzerát má najviac 30 fotiek.' : 'Fotky sa pred nahratím zmenšia.'}
      </p>
      {errors.length > 0 && <ul role="alert" className="mt-2 rounded-xl border border-danger bg-danger-bg px-4 py-3 text-base text-danger">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
    </div>
  );
}
