import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { confirmEmailLink } from '../../actions';
import { Button } from '@/components/ui/button';
import { CRM_LOGIN, isEmailLinkType, isTokenHash, needsNewPassword } from '@/lib/crm/guard';

export const metadata: Metadata = { title: 'Potvrdenie odkazu', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

/**
 * Odkaz z e-mailu (pozvánka, obnova hesla). Šablóny e-mailov v Supabase smerujú sem:
 * {{ .SiteURL }}/crm/auth/confirm/?token_hash={{ .TokenHash }}&type=invite (alebo type=recovery).
 * Jednorazový kód sa overí až po kliknutí na tlačidlo (POST). Bezpečnostné skenery e-mailov (napr. Outlook Safe Links)
 * odkazy otvárajú vopred cez GET; keby sa kód overil hneď, spotreboval by ho skener a človek by dostal „Odkaz je neplatný“.
 */
export default async function ConfirmLink({ searchParams }: { searchParams: Promise<{ token_hash?: string; type?: string }> }) {
  const { token_hash: tokenHash = '', type } = await searchParams;
  if (!isEmailLinkType(type) || !isTokenHash(tokenHash)) redirect(`${CRM_LOGIN}?odkaz=neplatny`);
  const invite = type === 'invite';
  const password = needsNewPassword(type);
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-4 py-10">
      <h1 className="text-3xl font-semibold">{invite ? 'Vitajte v Rozia CRM' : password ? 'Nové heslo' : 'Potvrdenie odkazu'}</h1>
      <p className="mt-1 mb-6 text-muted">
        {invite ? 'Pokračujte a nastavte si heslo, ktorým sa budete prihlasovať.' : password ? 'Pokračujte a nastavte si nové heslo.' : 'Pokračujte do Rozia CRM.'}
      </p>
      <form action={confirmEmailLink}>
        <input type="hidden" name="token_hash" value={tokenHash} />
        <input type="hidden" name="type" value={type} />
        <Button type="submit" full>Pokračovať</Button>
      </form>
    </main>
  );
}
