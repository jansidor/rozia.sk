'use client';

import { FileDown } from 'lucide-react';
import { Button } from './ui/button';
import { cn } from '@/lib/cn';

/** compact: na mobile len ikona (text ostáva pre čítačku obrazovky), od šírky sm aj s textom. */
export function PrintButton({ children, compact = false }: { children: string; compact?: boolean }) {
  return (
    <Button type="button" variant="secondary" className={cn('no-print', compact && 'px-3 sm:px-5')} onClick={() => window.print()}>
      <FileDown aria-hidden className="size-5" />
      {compact ? <span className="sr-only sm:not-sr-only">{children}</span> : children}
    </Button>
  );
}
