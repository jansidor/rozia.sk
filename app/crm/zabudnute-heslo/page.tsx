import type { Metadata } from 'next';
import Link from '@/components/crm-link';
import { requestPasswordReset } from '../actions';
import { inputStyles } from '@/components/ui/field';
import { SubmitButton } from '@/components/submit-button';
import { CrmAuthShell } from '@/components/crm-auth-shell';
import { Flash } from '@/components/crm-ui';
import { CRM_LOGIN } from '@/lib/crm/guard';
import { crmConfigured } from '@/lib/crm/session';

export const metadata: Metadata = { title: 'Zabudnuté heslo' };

export default async function ForgotPassword({ searchParams }: { searchParams: Promise<{ odoslane?: string }> }) {
  const { odoslane } = await searchParams;
  return (
    <CrmAuthShell>
      <h1 className="text-3xl font-semibold">Zabudnuté heslo</h1>
      <p className="mt-1 mb-6 text-muted">Pošleme vám odkaz, cez ktorý si nastavíte nové heslo.</p>
      {!crmConfigured && <Flash error="Obnova hesla nie je nastavená (chýbajú premenné Supabase)." />}
      {odoslane && <Flash ok="Ak je e-mail zaregistrovaný, odkaz na nové heslo sme práve poslali. Platí krátko, použite ho čím skôr." />}
      <form action={requestPasswordReset} className="space-y-4">
        <div>
          <label htmlFor="email" className="mb-1.5 block text-base font-medium">E-mail</label>
          <input id="email" name="email" type="email" autoComplete="username" required maxLength={254} className={inputStyles} />
        </div>
        <SubmitButton full pendingLabel="Posielam…">Poslať odkaz</SubmitButton>
      </form>
      <p className="mt-6"><Link href={CRM_LOGIN} className="font-medium text-green-700 underline">Späť na prihlásenie</Link></p>
    </CrmAuthShell>
  );
}
