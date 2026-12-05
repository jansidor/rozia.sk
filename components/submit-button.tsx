'use client';

import { useFormStatus } from 'react-dom';
import type { ComponentProps, ReactNode } from 'react';
import { Button } from './ui/button';

/**
 * Odosielacie tlačidlo formulára so stavom „pracujem“: počas odosielania je vypnuté (žiadne dvojité odoslanie)
 * a ukáže indikátor a text `pendingLabel`. Čítačke to oznámi aria-live na tlačidle.
 */
export function SubmitButton({ children, pendingLabel, ...props }: ComponentProps<typeof Button> & { pendingLabel: ReactNode }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending || props.disabled} aria-live="polite" {...props}>
      {pending ? (
        <>
          <span aria-hidden className="crm-spinner" />
          {pendingLabel}
        </>
      ) : (
        children
      )}
    </Button>
  );
}
