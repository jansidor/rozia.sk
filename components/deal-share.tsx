import { Link2, Link2Off } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { inputStyles } from '@/components/ui/field';
import { createDealShare, revokeDealShare } from '@/app/crm/actions';
import { site } from '@/lib/site';

/** Odkaz, na ktorom klient bez prihlásenia vidí len aktuálny krok obchodu a čo nasleduje. Maklér ho môže kedykoľvek zrušiť. */
export function DealShare({ mandateId, token, canCreate }: { mandateId: string; token: string | null; canCreate: boolean }) {
  const url = token ? `${site.url}/stav/${token}/` : null;
  return (
    <section id="odkaz-klient" className="mb-6 rounded-2xl border border-subtle bg-white p-4 shadow-card" aria-labelledby="odkaz-klient-h">
      <h2 id="odkaz-klient-h" className="text-lg font-semibold">Odkaz pre klienta na stav obchodu</h2>
      <p className="mt-1 text-muted">Klient cez neho bez prihlásenia uvidí len to, v ktorom kroku obchod je a čo bude nasledovať. Nezobrazí sa meno, adresa ani cena. Odkaz platí 90 dní, môžete ho kedykoľvek zrušiť.</p>
      {url ? (
        <div className="mt-3 space-y-3">
          <label className="block"><span className="mb-1 block text-base font-medium">Odkaz na poslanie klientovi</span>
            <input readOnly value={url} className={inputStyles} aria-label="Odkaz pre klienta" /></label>
          <form action={revokeDealShare}>
            <input type="hidden" name="id" value={mandateId} />
            <Button type="submit" variant="secondary"><Link2Off aria-hidden className="mr-2 size-5" />Zrušiť odkaz</Button>
          </form>
        </div>
      ) : canCreate ? (
        <form action={createDealShare} className="mt-3">
          <input type="hidden" name="id" value={mandateId} />
          <Button type="submit" variant="secondary"><Link2 aria-hidden className="mr-2 size-5" />Vytvoriť odkaz pre klienta</Button>
        </form>
      ) : null}
    </section>
  );
}
