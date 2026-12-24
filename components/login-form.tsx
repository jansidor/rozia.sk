'use client';

import { useActionState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { signInAnimated } from '@/app/crm/actions';
import { inputStyles } from '@/components/ui/field';
import { SubmitButton } from '@/components/submit-button';
import { Flash } from '@/components/crm-ui';
import { LOGIN_FAIL_EVENT, LOGIN_OK_EVENT } from '@/components/login-scene';
import { CRM_HOME } from '@/lib/crm/guard';
import { DraftLostMarker } from '@/components/form-draft';

/** Formulár prihlásenia: po správnych údajoch sa ulica rozsvieti a až potom sa otvorí CRM. */
export function LoginForm() {
  const router = useRouter();
  const [state, action, pending] = useActionState(signInAnimated, {});
  useEffect(() => {
    if (!state.ok) return;
    window.dispatchEvent(new Event(LOGIN_OK_EVENT));
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const t = setTimeout(() => router.replace(CRM_HOME), calm ? 150 : 1900);
    return () => clearTimeout(t);
  }, [state.ok, router]);
  useEffect(() => {
    if (state.error) window.dispatchEvent(new Event(LOGIN_FAIL_EVENT));
  }, [state]);
  const done = state.ok === true;
  return (
    <form action={action} className="space-y-4">
      <DraftLostMarker />
      {state.error && <Flash error={state.error} />}
      <div>
        <label htmlFor="email" className="mb-1.5 block text-base font-medium">E-mail</label>
        <input id="email" name="email" type="email" autoComplete="username" required maxLength={254} className={inputStyles} />
      </div>
      <div>
        <label htmlFor="password" className="mb-1.5 block text-base font-medium">Heslo</label>
        <input id="password" name="password" type="password" autoComplete="current-password" required maxLength={200} className={inputStyles} />
      </div>
      <SubmitButton full pendingLabel={done ? 'Vitajte…' : 'Prihlasujem…'} disabled={done}>{done ? 'Vitajte…' : 'Prihlásiť'}</SubmitButton>
      <span className="sr-only" aria-live="polite">{done ? 'Prihlásenie úspešné, otváram CRM.' : pending ? 'Prihlasujem' : ''}</span>
    </form>
  );
}
