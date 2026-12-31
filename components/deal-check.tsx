'use client';

import { useOptimistic, useState, useTransition } from 'react';
import { Square, SquareCheckBig } from 'lucide-react';
import { setDealCheck, toggleDealCheck } from '@/app/crm/actions';

/**
 * Jedna položka „Čo treba mať doložené“. Odškrtnutie sa ukáže hneď a uloží sa na pozadí (bez načítania stránky).
 * Pri zlyhaní sa vráti pôvodný stav a pod položkou je hláška. Bez JavaScriptu funguje ako doteraz (formulár s presmerovaním).
 */
export function DealCheck({ id, item, label, ok, view }: { id: string; item: string; label: string; ok: boolean; view: number }) {
  const [value, setValue] = useOptimistic(ok);
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();
  const Icon = value ? SquareCheckBig : Square;
  return (
    <form
      action={toggleDealCheck}
      data-repeat-ok
      onSubmit={(e) => {
        e.preventDefault();
        const next = !value;
        setError(null);
        start(async () => {
          setValue(next);
          try {
            const r = await setDealCheck(id, item, next);
            if (!r.ok) setError(r.error ?? 'Uloženie sa nepodarilo, skúste znova.');
          } catch {
            // Výpadok spojenia: stav sa vráti späť (useOptimistic) a maklér to vidí.
            setError('Uloženie sa nepodarilo, skontrolujte pripojenie a skúste znova.');
          }
        });
      }}
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="item" value={item} />
      <input type="hidden" name="done" value={ok ? '0' : '1'} />
      <input type="hidden" name="view" value={view} />
      <button type="submit" aria-pressed={value} className="flex min-h-11 w-full items-center gap-3 rounded-xl bg-white px-3 text-left ring-1 ring-subtle hover:ring-green-700">
        <Icon aria-hidden className={`size-5 shrink-0 ${value ? 'text-success' : 'text-control'}`} />
        <span className={value ? 'text-muted line-through decoration-1' : ''}>{label}</span>
      </button>
      {error && <p role="alert" className="mt-1 px-3 text-base text-danger">{error}</p>}
    </form>
  );
}
