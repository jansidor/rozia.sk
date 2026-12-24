'use client';

import type { ReactNode } from 'react';
import { clearAllDrafts } from '@/components/form-draft';

/** Odhlásenie: pred odoslaním zmaže rozpísané koncepty formulárov z prehliadača (spoločný počítač, telefón). */
export function LogoutForm({ action, className, children }: { action: () => Promise<void>; className?: string; children: ReactNode }) {
  return <form action={action} className={className} onSubmit={() => clearAllDrafts()}>{children}</form>;
}
