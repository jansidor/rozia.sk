'use client';

import { useEffect } from 'react';

/** Najkratší odstup dvoch odoslaní toho istého formulára; kratší (dvojklik, dvojité Enter) sa zahodí. */
export const DOUBLE_SUBMIT_MS = 1500;

/**
 * Poistka proti dvojitému kliku v celom CRM: druhé odoslanie rovnakého formulára do 1,5 s sa zahodí, takže nevznikne
 * duplicitná úloha, poznámka či udalosť. Tlačidlá sa nevypínajú (názov a hodnota tlačidla sa pri odoslaní zachovajú).
 * Chyba overenia formulára odoslanie neráta (to nevolá `submit`). Po návrate späť (bfcache) sa nič nepamätá.
 */
export function DoubleSubmitGuard() {
  useEffect(() => {
    const last = new WeakMap<HTMLFormElement, number>();
    const onSubmit = (e: Event) => {
      const form = e.target;
      if (!(form instanceof HTMLFormElement)) return;
      const now = Date.now();
      const prev = last.get(form);
      if (prev !== undefined && now - prev < DOUBLE_SUBMIT_MS) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      if (!e.defaultPrevented) last.set(form, now);
    };
    document.addEventListener('submit', onSubmit, true);
    return () => document.removeEventListener('submit', onSubmit, true);
  }, []);
  return null;
}
