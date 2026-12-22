import { CalendarSync } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { inputStyles } from '@/components/ui/field';
import { disableCalendarFeed, enableCalendarFeed, rotateCalendarFeed } from '@/app/crm/actions';
import { feedUrl } from '@/lib/crm/calendar-url';
import { site } from '@/lib/site';

/** Odber kalendára: súkromná adresa .ics, ktorú si maklér pridá do svojho kalendára (Google, Apple, Outlook). Mení sa sám, nič sa nenahráva späť. */
export function CalendarFeed({ token }: { token: string | null }) {
  const https = token ? feedUrl(site.url, token) : null;
  const webcal = token ? feedUrl(site.url, token, 'webcal') : null;
  return (
    <section id="kalendar" className="rounded-2xl border border-subtle bg-white p-5 shadow-card md:col-span-2" aria-labelledby="kalendar-h">
      <h2 id="kalendar-h" className="text-xl font-semibold">Kalendár vo vašom telefóne a počítači</h2>
      <p className="mt-1 text-muted">Úlohy s termínom, obhliadky a termíny náborov z Kalendára Rozie sa budú samy zobrazovať vo vašom Google, Apple alebo Outlook kalendári. Prenáša sa len názov a dátum (čas), nie poznámky. Zmeny v Rozii sa v kalendári objavia do niekoľkých hodín, v Google niekedy až za deň. Kalendár slúži len na čítanie, udalosti vytvorené tam sa do Rozie neprenesú.</p>
      {https && webcal ? (
        <div className="mt-4 space-y-4">
          <label className="block"><span className="mb-1 block text-base font-medium">Vaša súkromná adresa kalendára</span>
            <input readOnly value={https} className={inputStyles} aria-label="Adresa kalendára" /></label>
          <p className="rounded-xl border border-subtle bg-surface px-4 py-3">Adresu nikomu neposielajte a nezdieľajte. Kto ju má, vidí vaše termíny. Keď unikne, vymeňte ju tlačidlom nižšie.</p>
          <ol className="list-decimal space-y-1 pl-6">
            <li><strong>Google kalendár (počítač):</strong> Ďalšie kalendáre, plus, Z adresy URL. Vložte adresu vyššie. V telefóne sa objaví sám.</li>
            <li><strong>iPhone, iPad, Mac:</strong> <a href={webcal} className="font-medium underline">klepnite sem</a> a potvrďte Odoberať.</li>
            <li><strong>Outlook:</strong> Pridať kalendár, Odoberať z webu, vložte adresu.</li>
          </ol>
          <div className="flex flex-wrap gap-3">
            <form action={rotateCalendarFeed}><Button type="submit" variant="secondary">Vymeniť adresu</Button></form>
            <form action={disableCalendarFeed}><Button type="submit" variant="secondary">Vypnúť odber</Button></form>
          </div>
        </div>
      ) : (
        <form action={enableCalendarFeed} className="mt-4">
          <Button type="submit" variant="secondary"><CalendarSync aria-hidden className="mr-2 size-5" />Zapnúť odber kalendára</Button>
        </form>
      )}
    </section>
  );
}
