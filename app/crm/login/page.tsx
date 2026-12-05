import type { Metadata } from 'next';
import Link from 'next/link';
import { signIn } from '../actions';
import { inputStyles } from '@/components/ui/field';
import { Button } from '@/components/ui/button';
import { Flash } from '@/components/crm-ui';
import { crmConfigured } from '@/lib/crm/session';
import { demoMode } from '@/lib/data';
import { CRM_FORGOT } from '@/lib/crm/guard';

export const metadata: Metadata = { title: 'Prihlásenie' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ chyba?: string; odkaz?: string }> }) {
  const { chyba, odkaz } = await searchParams;
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-4 py-10">
      <h1 className="text-3xl font-semibold">Rozia CRM</h1>
      <p className="mt-1 mb-6 text-muted">Prihlásenie pre maklérov a administrátorov.</p>
      {!crmConfigured && (demoMode
        ? <Flash ok="Toto je náhľad s ukážkovými dátami bez databázy, prihlásenie tu nefunguje. CRM skúšajte na hlavnej adrese." />
        : <Flash error="Prihlásenie nie je nastavené (chýbajú premenné Supabase)." />)}
      {chyba && <Flash error="Prihlásenie sa nepodarilo. Skontrolujte e-mail a heslo." />}
      {odkaz && <Flash error="Odkaz z e-mailu je neplatný alebo už vypršal. Požiadajte o nový cez Zabudnuté heslo." />}
      <form action={signIn} className="space-y-4">
        <div>
          <label htmlFor="email" className="mb-1.5 block text-sm font-medium">E-mail</label>
          <input id="email" name="email" type="email" autoComplete="username" required maxLength={254} className={inputStyles} />
        </div>
        <div>
          <label htmlFor="password" className="mb-1.5 block text-sm font-medium">Heslo</label>
          <input id="password" name="password" type="password" autoComplete="current-password" required maxLength={200} className={inputStyles} />
        </div>
        <Button type="submit" full>Prihlásiť</Button>
      </form>
      <p className="mt-6"><Link href={CRM_FORGOT} className="font-medium text-green-700 underline">Zabudnuté heslo</Link></p>
    </main>
  );
}
