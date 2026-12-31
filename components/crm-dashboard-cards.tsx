import Link from '@/components/crm-link';
import { ArrowRight } from 'lucide-react';
import { birthdayHref, birthdayLabel, daysUntilBirthday, type Birthday } from '@/lib/crm/birthdays';
import { careerProgress, coefText, dealsNum, type CareerStatus } from '@/lib/crm/career';
import { careerFooter, euroText, nearLevelLine } from '@/lib/crm/dashboard';
import { TONE } from '@/lib/crm/tone';
import { BuildingArt, CalendarArt, GiftArt, HomeHeartArt, PersonBadgeArt, TrophyArt } from './crm-illustrations';
import { initials, RANKING_TABS, ratioText, type RankingKey, type RankingRow } from '@/lib/crm/ranking';

const card = 'rounded-2xl border border-subtle bg-white shadow-card';

/** Karta „Gratulujeme“: produkcia za minulý mesiac, ako v starom CRM. */
export function CongratsCard({ name, gross, net, career }: { name: string; gross: number; net: number; career: CareerStatus | null }) {
  const near = nearLevelLine(career);
  const none = gross === 0 && net === 0;
  return (
    <section aria-labelledby="gratulujeme" className={`${card} relative mb-6 overflow-hidden border-t-4 border-t-[#f59e0b] bg-white p-5 xl:col-span-7`}>
      <div className="pr-20 sm:pr-40">
        <h2 id="gratulujeme" className="text-2xl font-semibold">{none ? `Dobrý deň, ${name}` : `Gratulujeme ${name}!`}</h2>
        <p className="mt-1 text-muted">{none ? 'Minulý mesiac si ešte nemal/a žiadnu produkciu' : 'Minulý mesiac si urobil/a produkciu'}</p>
        <p className="mt-3 text-2xl font-semibold text-green-700">{euroText(gross)} / {euroText(net)}</p>
        <p className="text-muted">Hrubá odmena / netto odmena</p>
        {near && <p className="mt-3 text-lg">{near}</p>}
      </div>
      <TrophyArt className="absolute right-3 top-1/2 size-28 -translate-y-1/2 sm:right-8 sm:size-36" />
    </section>
  );
}

/** Dvojkarta: všetky aktívne nehnuteľnosti kancelárie a moje. */
export function ListingsPair({ total, mine }: { total: number; mine: number }) {
  const cell = 'flex flex-col gap-2 p-5 transition-colors first:hover:bg-[#f0fdfa] last:hover:bg-[#fff1f4]';
  return (
    <section aria-label="Nehnuteľnosti" className={`${card} mb-6 grid grid-cols-2 divide-x divide-subtle overflow-hidden xl:col-span-5`}>
      <Link href="/crm/nabory/" className={`${cell} hover:text-green-800`}>
        <span aria-hidden className="grid size-16 place-items-center rounded-2xl bg-[#e6faf6]"><BuildingArt className="size-11" /></span>
        <span className="text-lg text-muted">Celkový počet nehnuteľností</span>
        <span className="text-3xl font-semibold">{total}</span>
      </Link>
      <Link href="/crm/nabory/" className={`${cell} hover:text-green-800`}>
        <span aria-hidden className="grid size-16 place-items-center rounded-2xl bg-[#fff1f4]"><HomeHeartArt className="size-11" /></span>
        <span className="text-lg text-muted">Moje nehnuteľnosti</span>
        <span className="text-3xl font-semibold">{mine}</span>
      </Link>
    </section>
  );
}

/** Narodeniny s prepínačom Spolupracovníci / Klienti a menami na dnes a zajtra. */
export function BirthdaysCard({ items, tab, today, days, nameDays, wrapped = false }: { wrapped?: boolean; items: Birthday[]; tab: 'kolega' | 'klient'; today: string; days: number; nameDays: { today: string | null; tomorrow: string | null } | null }) {
  const shown = items.filter((b) => b.kind === tab);
  const tabCls = (on: boolean) => 'inline-flex min-h-11 items-center rounded-lg px-4 font-semibold ' + (on ? 'bg-green-950 text-white' : 'text-green-900 hover:bg-green-50');
  return (
    <section aria-labelledby="narodeniny" className={`${card} p-5 ${wrapped ? '' : 'mb-6 xl:col-span-6'}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="narodeniny" className="flex items-center gap-3 text-2xl font-semibold"><span aria-hidden className="grid size-11 place-items-center rounded-xl bg-[#fff1f4]"><GiftArt className="size-8" /></span>Narodeniny</h2>
        <nav aria-label="Narodeniny pre" className="flex gap-1">
          <Link href="/crm/" replace aria-current={tab === 'kolega' ? 'true' : undefined} className={tabCls(tab === 'kolega')}>Spolupracovníci</Link>
          <Link href="/crm/?narodeniny=klienti" replace aria-current={tab === 'klient' ? 'true' : undefined} className={tabCls(tab === 'klient')}>Klienti</Link>
        </nav>
      </div>
      {shown.length === 0 ? (
        <p className="mt-4 flex flex-col items-center gap-2 text-center text-lg text-muted"><CalendarArt className="size-16" />Žiadne nadchádzajúce narodeniny</p>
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
    <section aria-labelledby="pozicia" className={`${card} mb-6 p-5 xl:col-span-6`}>
      <h2 id="pozicia" className="text-center text-xl font-semibold">Aktuálna pozícia</h2>
      <div className="mt-3 rounded-xl bg-[#f1f7fe] p-5 text-center">
        <span className="inline-block rounded-md bg-green-700 px-3 py-1 font-semibold text-white">{career.level_name ?? 'Zatiaľ bez úrovne'}</span>
        <PersonBadgeArt className="mx-auto mt-2 size-16" />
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
          <p className="mt-3 text-center text-lg">{dealsNum(prog.done)} z {dealsNum(prog.need)} {prog.need === 1 ? 'obchodu' : 'obchodov'}</p>
          <div role="progressbar" aria-valuemin={0} aria-valuemax={prog.need} aria-valuenow={prog.done} aria-label="Postup na vyššiu pozíciu" className="mt-2 h-5 overflow-hidden rounded-full bg-surface">
            <div className="h-full rounded-full bg-gradient-to-r from-green-700 to-[#0d9488]" style={{ width: `${Math.round(prog.ratio * 100)}%` }} />
          </div>
          <h3 className="mt-6 text-center text-xl font-semibold">Budúca pozícia</h3>
          <div className="mt-3 rounded-xl bg-[#fff3cf] p-5 text-center">
            <span className="inline-block rounded-md bg-[#7a3e00] px-3 py-1 font-semibold text-white">{career.next_name}</span>
            <TrophyArt className="mx-auto mt-1 size-20" />
            {career.next_coef != null && <p className="mt-1 text-2xl font-semibold">{coefText(career.next_coef)}</p>}
          </div>
        </>
      )}
      {footer && <p className="mt-5 rounded-xl bg-green-950 p-4 text-center font-semibold text-white">{footer}</p>}
    </section>
  );
}

/** Rebríček maklérov: záložka určuje, podľa čoho sa počíta poradie. Maklér vidí len svoj riadok, admin všetkých (rozhoduje databáza). */
export function RankingCard({ rows, tab, photos, days, baseQuery }: { rows: RankingRow[]; tab: RankingKey; photos: Map<string, string>; days: number; baseQuery: string }) {
  const tabCls = (on: boolean) => 'inline-flex min-h-11 shrink-0 items-center border-b-2 px-4 font-semibold ' + (on ? 'border-green-700 text-green-700' : 'border-transparent text-green-950 hover:text-green-700');
  const th = 'whitespace-nowrap px-3 py-3 text-left text-base font-semibold uppercase tracking-wide';
  const td = 'whitespace-nowrap px-3 py-3 text-lg';
  return (
    <section aria-labelledby="rebricek" className={`${card} mb-6 p-5 xl:col-span-12`}>
      <h2 id="rebricek" className="text-xl font-semibold">Rebríček maklérov</h2>
      <p className="mt-1 text-muted">Za posledných {days} dní. Poradie podľa záložky: {RANKING_TABS.find((t) => t.key === tab)!.label}.</p>
      <nav aria-label="Poradie podľa" className="scroll-hint -mx-1 mt-3 flex overflow-x-auto border-b border-subtle">
        {RANKING_TABS.map((t) => (
          <Link key={t.key} href={`/crm/?${baseQuery}rebricek=${t.key}`} replace aria-current={t.key === tab ? 'true' : undefined} className={tabCls(t.key === tab)}>{t.label}</Link>
        ))}
      </nav>
      {rows.length === 0 ? (
        <p className="mt-4 text-muted">Zatiaľ bez údajov.</p>
      ) : (
        <div className="scroll-hint mt-2 overflow-x-auto">
          <table className="w-full min-w-[44rem] border-collapse">
            <thead>
              <tr className="border-b border-subtle">
                <th scope="col" className={th}>Pozícia</th><th scope="col" className={th}>Meno</th><th scope="col" className={th}>Nabraté</th><th scope="col" className={th}>Predané</th>
                <th scope="col" className={th}>Netto</th><th scope="col" className={th}>Brutto</th><th scope="col" className={th}>Očakávané provízie</th><th scope="col" className={th}>Ratio</th><th scope="col" className={th}>Počet spoluprác</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.staff_id} className="border-b border-subtle">
                  <td className={`${td} text-center text-2xl font-semibold text-muted`}>{r.pos}</td>
                  <td className={td}>
                    <span className="flex items-center gap-3">
                      {photos.get(r.staff_id)
                        // eslint-disable-next-line @next/next/no-img-element
                        ? <img src={photos.get(r.staff_id)} alt="" className="size-11 rounded-full object-cover" />
                        : <span aria-hidden className="grid size-11 place-items-center rounded-full bg-green-950 font-semibold text-white">{initials(r.full_name)}</span>}
                      {r.full_name}
                    </span>
                  </td>
                  <td className={td}>{r.acquired}</td><td className={td}>{r.sold}</td>
                  <td className={td}>{euroText(Number(r.net))}</td><td className={td}>{euroText(Number(r.gross))}</td><td className={td}>{euroText(Number(r.expected))}</td>
                  <td className={td}>{ratioText(r.ratio)}</td><td className={td}>{r.collabs}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
