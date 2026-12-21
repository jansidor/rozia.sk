'use client';

import { useState } from 'react';
import { Copy } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState<'idle' | 'ok' | 'bad'>('idle');
  return (
    <Button type="button" variant="secondary" size="sm" onClick={() => navigator.clipboard.writeText(text).then(() => setState('ok'), () => setState('bad'))}>
      <Copy aria-hidden className="size-4" /> <span aria-live="polite">{state === 'ok' ? 'Skopírované' : state === 'bad' ? 'Nepodarilo sa skopírovať' : label}</span>
    </Button>
  );
}
