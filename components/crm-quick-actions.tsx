'use client';
import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { Plus } from 'lucide-react';

export interface QuickAction { href: string; label: string; icon: ReactNode }

/** Plávajúce tlačidlo rýchlych akcií (len Prehľad). Zatvára sa Esc, klikom mimo a po výbere akcie. */
export function QuickActions({ actions }: { actions: QuickAction[] }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open]);
  if (actions.length === 0) return null;
  return (
    <>
      {open && <button type="button" aria-label="Zavrieť rýchle akcie" onClick={() => setOpen(false)} className="crm-scrim fixed inset-0 z-30 cursor-default bg-green-950/30" />}
      <div className="fixed bottom-5 right-5 z-40 flex flex-col items-end gap-3 pb-[env(safe-area-inset-bottom)]">
        {open && (
          <ul id="crm-quick" className="flex flex-col items-end gap-2">
            {actions.map((a, i) => (
              <li key={a.href} className="crm-fab-item" style={{ ['--i' as string]: actions.length - i }}>
                <Link href={a.href} onClick={() => setOpen(false)} className="flex min-h-11 items-center gap-2 rounded-full bg-white px-4 font-semibold text-green-950 shadow-lift ring-1 ring-subtle hover:bg-green-50">
                  <span aria-hidden className="text-green-700">{a.icon}</span>
                  {a.label}
                </Link>
              </li>
            ))}
          </ul>
        )}
        <button
          type="button"
          aria-expanded={open}
          aria-controls="crm-quick"
          aria-label={open ? 'Zavrieť rýchle akcie' : 'Rýchle akcie'}
          onClick={() => setOpen((o) => !o)}
          className="btn-press crm-fab grid size-14 place-items-center rounded-full bg-green-950 text-white shadow-lift hover:bg-green-900"
          data-open={open || undefined}
        >
          <Plus aria-hidden className="size-7" />
        </button>
      </div>
    </>
  );
}
