'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { announceSubmitCancelled } from '@/components/double-submit-guard';

/**
 * Formulár, ktorý sa dá odoslať len raz: po prvom odoslaní zablokuje tlačidlá (opakované kliky nič nerobia), ukáže „pending“ stav
 * a pošle jednorazový `token`, podľa ktorého server nevytvorí duplicitný záznam. Po návrate späť (bfcache) sa odomkne.
 */
export function GuardedForm({ action, pendingLabel, className, children }: { action: string; pendingLabel: string; className?: string | undefined; children: ReactNode }) {
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState<string[]>([]);
  const token = useRef('');
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    token.current = crypto.randomUUID();
    const unlock = (e: PageTransitionEvent) => {
      if (e.persisted) { setBusy(false); token.current = crypto.randomUUID(); }
    };
    window.addEventListener('pageshow', unlock);
    return () => window.removeEventListener('pageshow', unlock);
  }, []);

  return (
    <form
      ref={form}
      method="post"
      action={action}
      className={`${className ?? ''} [&[aria-busy=true]_button[type=submit]]:opacity-60`}
      aria-busy={busy}
      noValidate
      onSubmit={(e) => {
        if (busy) { e.preventDefault(); return; }
        const gaps = findMissing(e.currentTarget);
        if (gaps.length > 0) {
          // Vlastná kontrola namiesto bubliny prehliadača (tá pri dlhom formulári a rádiových tlačidlách ľahko unikne).
          e.preventDefault();
          announceSubmitCancelled(e.currentTarget);
          setMissing(gaps.map((g) => g.label));
          gaps[0]?.focus.scrollIntoView({ behavior: 'smooth', block: 'center' });
          (gaps[0]?.focus as HTMLElement | undefined)?.focus({ preventScroll: true });
          return;
        }
        setMissing([]);
        const t = form.current?.elements.namedItem('token');
        if (t instanceof HTMLInputElement) t.value = token.current;
        setBusy(true);
      }}
    >
      <input type="hidden" name="token" defaultValue="" />
      {children}
      {missing.length > 0 && !busy && (
        <p role="alert" className="rounded-xl border border-danger bg-danger-bg px-4 py-3 text-base font-medium text-danger">
          Nábor sa nevytvoril, chýba: {missing.join(', ')}. Doplňte zvýraznené polia a skúste znova.
        </p>
      )}
      {busy && <p role="status" className="rounded-xl bg-info-bg p-3 text-info">{pendingLabel}</p>}
    </form>
  );
}

interface Gap { label: string; focus: HTMLElement }

/** Povinné polia (`required`), ktoré nie sú vyplnené; zvýrazní ich (aria-invalid) a vráti názvy v poradí vo formulári. */
function findMissing(form: HTMLFormElement): Gap[] {
  const gaps: Gap[] = [];
  const seen = new Set<string>();
  for (const el of Array.from(form.elements)) {
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) || !el.required || el.disabled) continue;
    const radio = el instanceof HTMLInputElement && el.type === 'radio';
    if (radio) {
      if (seen.has(el.name)) continue;
      seen.add(el.name);
    }
    const ok = radio ? Boolean(form.querySelector(`input[type=radio][name="${el.name}"]:checked`)) : el.value.trim() !== '';
    const group = radio ? el.closest('fieldset') : null;
    const target: HTMLElement = group ?? el;
    if (ok) { target.removeAttribute('aria-invalid'); target.classList.remove('ring-2', 'ring-danger', 'rounded-xl'); continue; }
    target.setAttribute('aria-invalid', 'true');
    target.classList.add('ring-2', 'ring-danger', 'rounded-xl');
    const label = (group?.querySelector('legend')?.textContent ?? form.querySelector(`label[for="${el.id}"]`)?.textContent ?? el.name).replace(/\?$/, '').trim();
    gaps.push({ label, focus: el });
  }
  return gaps;
}
