import Link from 'next/link';
import { ArrowRight, Building2, CalendarX, Gift, Home, Trophy, UserRound } from 'lucide-react';
import { birthdayHref, birthdayLabel, daysUntilBirthday, type Birthday } from '@/lib/crm/birthdays';
import { careerProgress, coefText, type CareerStatus } from '@/lib/crm/career';
import { careerFooter, euroText, nearLevelLine } from '@/lib/crm/dashboard';

const card = 'rounded-2xl border border-subtle bg-white shadow-card';

/** Karta „Gratulujeme“: produkcia za minulý mesiac, ako v starom CRM. */
export function CongratsCard({ name, gross, net, career }: { name: string; gross: number; net: number; career: CareerStatus | null }) {
  const near = nearLevelLine(career);
  return (
    <section aria-labelledby="gratulujeme" className={`${card} relative mb-6 overflow-hidden p-5`}>
      <div className="pr-20 sm:pr-40">
        <h2 id="gratulujeme" className="text-2xl font-semibold">Gratulujeme {name}!</h2>
        <p className="mt-1 text-muted">Minulý mesiac si urobil/a produkciu</p>
        <p className="mt-3 text-2xl font-semibold text-green-700">{euroText(gross)} / {euroText(net)}</p>
        <p className="text-muted">Hrubá odmena / netto odmena</p>
        {near && <p className="mt-3 text-lg">{near}</p>}
      </div>
      <Trophy aria-hidden className="absolute right-4 top-1/2 size-20 -translate-y-1/2 text-green-500 sm:right-8 sm:size-28" strokeWidth={1.25} />
    </section>
  );
}

/** Dvojkarta: všetky aktívne nehnuteľnosti kancelárie a moje. */
export function ListingsPair({ total, mine }: { total: number; mine: number }) {
  const cell = 'flex flex-col gap-3 p-5';
  return (
    <section aria-label="Nehnuteľnosti" className={`${card} mb-6 grid grid-cols-2 divide-x divide-subtle`}>
      <Link href="/crm/nabory/" className={`${cell} hover:text-green-800`}>
        <Building2 aria-hidden className="size-10 text-green-700" strokeWidth={1.5} />
        <span className="text-lg text-muted">Celkový počet nehnuteľností</span>
        <span className="text-3xl font-semibold">{total}</span>
      </Link>
      <Link href="/crm/nabory/" className={`${cell} hover:text-green-800`}>
        <Home aria-hidden className="size-10 text-green-700" strokeWidth={1.5} />
        <span className="text-lg text-muted">Moje nehnuteľnosti</span>
        <span className="text-3xl font-semibold">{mine}</span>
      </Link>
    </section>
  );
}

/** Narodeniny s prepínačom Spolupracovníci / Klienti a menami na dnes a zajtra. */
export function BirthdaysCard({ items, tab, today, days, nameDays }: { items: Birthday[]; tab: 'kolega' | 'klient'; today: string; days: number; nameDays: { today: string | null; tomorrow: string | null } | null }) {
  const shown = items.filter((b) => b.kind === tab);
  const tabCls = (on: boolean) => 'inline-flex min-h-11 items-center rounded-lg px-4 font-semibold ' + (on ? 'bg-green-950 text-white' : 'text-green-900 hover:bg-green-50');
  return (
    <section aria-labelledby="narodeniny" className={`${card} mb-6 p-5`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="narodeniny" className="flex items-center gap-3 text-2xl font-semibold"><Gift aria-hidden className="size-8 text-green-700" strokeWidth={1.5} />Narodeniny</h2>
        <nav aria-label="Narodeniny pre" className="flex gap-1">
          <Link href="/crm/" replace aria-current={tab === 'kolega' ? 'true' : undefined} className={tabCls(tab === 'kolega')}>Spolupracovníci</Link>
          <Link href="/crm/?narodeniny=klienti" replace aria-current={tab === 'klient' ? 'true' : undefined} className={tabCls(tab === 'klient')}>Klienti</Link>
        </nav>
      </div>
      {shown.length === 0 ? (
        <p className="mt-6 flex flex-col items-center gap-2 text-center text-lg text-muted"><CalendarX aria-hidden className="size-10" strokeWidth={1.5} />Žiadne nadchádzajúce narodeniny</p>
      ) : (
        <ul className="mt-3 divide-y divide-subtle">
          {shown.slice(0, 8).map((b) => {
            const href = birthdayHref(b);
            const row = (
              <span className="flex min-h-11 items-center justify-between gap-3 py-2">
                <span>{b.who}</span>
                <span className="shrink-0 font-semibold">{birthdayLabel(daysUntilBirthday(b.on_date, today))}</span>
              </span>
            );
            return <li key={`${b.kind}-${b.entity_id}`}>{href ? <Link href={href} className="block hover:text-green-800">{row}</Link> : row}</li>;
          })}
        </ul>
      )}
      <p className="mt-1 text-sm text-muted sr-only">Zobrazené narodeniny na najbližších {days} dní.</p>
      {nameDays && (
        <p className="mt-4 border-t border-subtle pt-4 text-center text-muted">
          Meniny{nameDays.today && <> dnes oslavuje <strong className="text-green-950">{nameDays.today}</strong></>}
          {nameDays.today && nameDays.tomorrow && ','}
          {nameDays.tomorrow && <> zajtra <strong className="text-green-950">{nameDays.tomorrow}</strong></>}
        </p>
      )}
    </section>
  );
}

/** Aktuálna pozícia, postup a budúca pozícia, len čítanie z Nastavenia → Kariérne úrovne. */
export function CareerCard({ career }: { career: CareerStatus | null }) {
  if (!career || (!career.level_name && !career.next_name)) return null;
  const prog = careerProgress(career);
  const footer = careerFooter(career);
  return (
    <section aria-labelledby="pozicia" className={`${card} mb-6 p-5`}>
      <h2 id="pozicia" className="text-center text-xl font-semibold">Aktuálna pozícia</h2>
      <div className="mt-3 rounded-xl bg-surface p-5 text-center">
        <span className="inline-block rounded-md bg-green-700 px-3 py-1 font-semibold text-white">{career.level_name ?? 'Zatiaľ bez úrovne'}</span>
        <UserRound aria-hidden className="mx-auto mt-3 size-10 text-green-700" strokeWidth={1.5} />
        {career.level_coef != null && <p className="mt-1 text-2xl font-semibold">{coefText(career.level_coef)}</p>}
      </div>
      {prog && career.next_name && (
        <>
          <h3 className="mt-6 text-center text-xl font-semibold">Postup na vyššiu pozíciu</h3>
          {(career.level_coef != null || career.next_coef != null) && (
            <p className="mt-3 flex items-center justify-center gap-3 text-2xl font-semibold">
              {coefText(career.level_coef)}<ArrowRight aria-hidden className="size-6 text-muted" />{coefText(career.next_coef)}
            </p>
          )}
          <p className="mt-3 text-center text-lg">{prog.done} z {prog.need} {prog.need === 1 ? 'obchodu' : 'obchodov'}</p>
          <div role="progressbar" aria-valuemin={0} aria-valuemax={prog.need} aria-valuenow={prog.done} aria-label="Postup na vyššiu pozíciu" className="mt-2 h-5 overflow-hidden rounded-full bg-surface">
            <div className="h-full rounded-full bg-green-500" style={{ width: `${Math.round(prog.ratio * 100)}%` }} />
          </div>
          <h3 className="mt-6 text-center text-xl font-semibold">Budúca pozícia</h3>
          <div className="mt-3 rounded-xl bg-green-50 p-5 text-center">
            <span className="inline-block rounded-md bg-green-950 px-3 py-1 font-semibold text-white">{career.next_name}</span>
            <Trophy aria-hidden className="mx-auto mt-3 size-10 text-green-700" strokeWidth={1.5} />
            {career.next_coef != null && <p className="mt-1 text-2xl font-semibold">{coefText(career.next_coef)}</p>}
          </div>
        </>
      )}
      {footer && <p className="mt-5 rounded-xl bg-green-950 p-4 text-center font-semibold text-white">{footer}</p>}
    </section>
  );
}
