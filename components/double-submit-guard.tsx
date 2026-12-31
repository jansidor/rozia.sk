'use client';

import { useEffect } from 'react';

/** Najkratší odstup dvoch odoslaní toho istého formulára; kratší (dvojklik, dvojité Enter) sa zahodí. */
export const DOUBLE_SUBMIT_MS = 1500;

/** Udalosť, ktorou formulár oznámi, že jeho odoslanie sám zrušil (vlastná kontrola povinných polí, bez pripojenia): poistka ho neráta. */
export const SUBMIT_CANCELLED_EVENT = 'rozia:submit-cancelled';

/** Zavolať po `preventDefault()` na odoslaní, ktoré sa nekonalo, aby oprava a hneď nové odoslanie nebolo zahodené ako dvojklik. */
export function announceSubmitCancelled(form: HTMLFormElement): void {
  form.dispatchEvent(new CustomEvent(SUBMIT_CANCELLED_EVENT, { bubbles: true }));
}

/**
 * Poistka proti dvojitému kliku v celom CRM: druhé odoslanie rovnakého formulára do 1,5 s sa zahodí, takže nevznikne
 * duplicitná úloha, poznámka či udalosť. Tlačidlá sa nevypínajú (názov a hodnota tlačidla sa pri odoslaní zachovajú).
 * Formulár s atribútom `data-repeat-ok` (chat, pomocník) sa nekontroluje: tam sú dve rovnaké správy za sebou oprávnené.
 * Chyba overenia formulára odoslanie neráta (to nevolá `submit`). Po návrate späť (bfcache) sa nič nepamätá.
 */
export function DoubleSubmitGuard() {
  useEffect(() => {
    const last = new WeakMap<HTMLFormElement, number>();
    const onSubmit = (e: Event) => {
      const form = e.target;
      if (!(form instanceof HTMLFormElement) || form.hasAttribute('data-repeat-ok')) return;
      const now = Date.now();
      const prev = last.get(form);
      if (prev !== undefined && now - prev < DOUBLE_SUBMIT_MS) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      if (!e.defaultPrevented) last.set(form, now);
    };
    const onCancelled = (e: Event) => { if (e.target instanceof HTMLFormElement) last.delete(e.target); };
    document.addEventListener('submit', onSubmit, true);
    document.addEventListener(SUBMIT_CANCELLED_EVENT, onCancelled);
    return () => {
      document.removeEventListener('submit', onSubmit, true);
      document.removeEventListener(SUBMIT_CANCELLED_EVENT, onCancelled);
    };
  }, []);
  return null;
}
