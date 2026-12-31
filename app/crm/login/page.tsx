import type { Metadata } from 'next';
import Link from '@/components/crm-link';
import { LoginForm } from '@/components/login-form';
import { CrmAuthShell } from '@/components/crm-auth-shell';
import { Flash } from '@/components/crm-ui';
import { crmConfigured } from '@/lib/crm/session';
import { demoMode } from '@/lib/data';
import { CRM_FORGOT } from '@/lib/crm/guard';

export const metadata: Metadata = { title: 'Prihlásenie' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ chyba?: string; odkaz?: string }> }) {
  const { chyba, odkaz } = await searchParams;
  return (
    <CrmAuthShell>
      <h1 className="text-3xl font-semibold">Prihlásenie do CRM</h1>
      <p className="mt-1 mb-6 text-muted">Pre maklérov a administrátorov.</p>
      {!crmConfigured && (demoMode
        ? <Flash ok="Toto je náhľad s ukážkovými dátami bez databázy, prihlásenie tu nefunguje. CRM skúšajte na hlavnej adrese." />
        : <Flash error="Prihlásenie nie je nastavené (chýbajú premenné Supabase)." />)}
      {chyba && <Flash error="Prihlásenie sa nepodarilo. Skontrolujte e-mail a heslo." />}
      {odkaz && <Flash error="Odkaz z e-mailu je neplatný alebo už vypršal. Požiadajte o nový cez Zabudnuté heslo." />}
      <LoginForm />
      <p className="mt-6"><Link href={CRM_FORGOT} className="font-medium text-green-700 underline">Zabudnuté heslo</Link></p>
    </CrmAuthShell>
  );
}
