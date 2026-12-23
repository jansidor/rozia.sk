import { CalendarCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { disconnectGoogle, syncGoogleNow } from '@/app/crm/actions';

export interface GoogleLinkState { last_sync_at: string | null; last_error: string | null }

const when = (iso: string) => new Intl.DateTimeFormat('sk-SK', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Bratislava' }).format(new Date(iso));

/** Prepojenie s Google kalendárom makléra: Rozia do neho zapisuje úlohy a termíny (jednosmerne). Zobrazí sa len, keď je funkcia zapnutá vo Verceli. */
export function GoogleCalendarSync({ link }: { link: GoogleLinkState | null }) {
  return (
    <section id="google" className="rounded-2xl border border-subtle bg-white p-5 shadow-card md:col-span-2" aria-labelledby="google-h">
      <h2 id="google-h" className="text-xl font-semibold">Zápis do Google kalendára</h2>
      <p className="mt-1 text-muted">Rozia sama zapíše vaše úlohy s termínom, obhliadky a termíny náborov do vášho Google kalendára a udržiava ich aktuálne (po zmene hneď po stlačení Synchronizovať, inak raz denne). Zapisuje sa len názov a dátum alebo čas, nie poznámky. Zmeny urobené v Google sa do Rozie neprenášajú. Prístup môžete kedykoľvek odpojiť.</p>
      {link ? (
        <div className="mt-4 space-y-3">
          <p>Stav: <strong>pripojené</strong>{link.last_sync_at ? `, naposledy zosúladené ${when(link.last_sync_at)}` : ''}.</p>
          {link.last_error && <p role="alert" className="rounded-xl bg-danger-bg p-3 text-danger">{link.last_error}</p>}
          <div className="flex flex-wrap gap-3">
            <form action={syncGoogleNow}><Button type="submit" variant="secondary">Synchronizovať teraz</Button></form>
            <form action={disconnectGoogle}><Button type="submit" variant="secondary">Odpojiť Google kalendár</Button></form>
          </div>
        </div>
      ) : (
        <a href="/api/google/start/" className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl border-2 border-green-950 bg-white px-4 font-semibold hover:bg-green-50"><CalendarCheck aria-hidden className="size-5" />Prepojiť s Google kalendárom</a>
      )}
    </section>
  );
}
