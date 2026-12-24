'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { logBrowserError } from './error-actions';

/**
 * Chybová stránka CRM. Chyby servera (majú digest) zapisuje instrumentation.ts; sem sa posielajú len chyby vykresľovania v prehliadači,
 * aby sa žiadna nezapísala dvakrát. Zapíše sa len cesta bez id a očistený text, nič z formulárov.
 */
export default function CrmError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const pathname = usePathname();
  useEffect(() => {
    if (!error.digest) void logBrowserError(pathname, error.message);
  }, [error, pathname]);

  return (
    <main className="mx-auto max-w-xl p-6">
      <h1 className="text-2xl font-semibold">Niečo sa pokazilo</h1>
      <p className="mt-3">Stránku sa nepodarilo zobraziť. Správca o chybe vie. Skúste to znova, alebo sa vráťte na prehľad.</p>
      <div className="mt-5 flex flex-wrap gap-2">
        <button type="button" onClick={reset} className="inline-flex min-h-11 items-center rounded-xl bg-green-950 px-5 font-semibold text-white hover:bg-green-900">Skúsiť znova</button>
        <a href="/crm/" className="inline-flex min-h-11 items-center rounded-xl border-2 border-green-950 px-5 font-semibold text-green-950 hover:bg-green-50">Späť na prehľad</a>
      </div>
    </main>
  );
}
