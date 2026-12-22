'use client';

import type { ReactNode } from 'react';

/** Tlačidlo odoslania, ktoré sa pred odoslaním opýta na potvrdenie (napr. vypnutie účtu). */
export function ConfirmSubmit({ message, className, label, children }: { message: string; className?: string; label: string; children: ReactNode }) {
  return (
    <button
      type="submit"
      aria-label={label}
      title={label}
      className={className}
      onClick={(e) => { if (!window.confirm(message)) e.preventDefault(); }}
    >
      {children}
    </button>
  );
}
