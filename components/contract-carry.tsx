'use client';

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

/**
 * Čo maklér zadal v jednom dokumente náboru (kupujúci, záloha, parcely…), ponúkne sa aj v ostatných dokumentoch tej istej stránky.
 * Hodnoty žijú len v pamäti prehliadača na tejto stránke (React state): nikam sa neposielajú ani neukladajú, po obnovení stránky zmiznú.
 */
interface Carry { store: Record<string, string>; put: (values: Record<string, string>) => void }
const Ctx = createContext<Carry | null>(null);

export function CarryProvider({ children }: { children: ReactNode }) {
  const [store, setStore] = useState<Record<string, string>>({});
  const put = useCallback((values: Record<string, string>) => {
    setStore((s) => {
      let changed = false;
      const n = { ...s };
      for (const [k, v] of Object.entries(values)) if ((n[k] ?? '') !== v) { n[k] = v; changed = true; }
      return changed ? n : s;
    });
  }, []);
  const value = useMemo(() => ({ store, put }), [store, put]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useCarry = (): Carry | null => useContext(Ctx);
