import { careerSentence, type CareerStatus } from '@/lib/crm/career';
import type { Metadata } from 'next';
import { requireStaff } from '@/lib/crm/session';
import { Flash, PageTitle } from '@/components/crm-ui';
import { Button } from '@/components/ui/button';
import { inputStyles } from '@/components/ui/field';
import { AVAILABILITY_LABEL, ROLE_LABEL } from '@/lib/crm/nav';
import { removeStaffPhoto, saveMyProfile, setMyAvailability, setPassword } from '../../actions';
import { StaffProfileFields, type ProfileValues } from '@/components/staff-profile-fields';
import { PushSettings, type PushSub } from '@/components/push-settings';
import { pushPublicKey } from '@/lib/crm/push';
import { StaffPhoto } from '@/components/staff-photo';
import { signedUrls } from '@/lib/crm/service';
import { STAFF_PHOTO_BUCKET } from '@/lib/crm/profile';
import { CalendarFeed } from '@/components/calendar-feed';
import { GoogleCalendarSync, type GoogleLinkState } from '@/components/google-calendar-sync';
import { googleConfigured } from '@/lib/crm/google-calendar';
import { sealAvailable } from '@/lib/crm/secret-box';
import { LegacyDeals } from '@/components/legacy-deals';
import { loadLegacyDeals } from '@/lib/crm/legacy-deals';

export const metadata: Metadata = { title: 'Môj účet' };

const dateSk = (iso: string) => new Intl.DateTimeFormat('sk-SK', { dateStyle: 'medium', timeZone: 'Europe/Bratislava' }).format(new Date(`${iso}T12:00:00Z`));

export default async function Account({ searchParams }: { searchParams: Promise<{ ok?: string; chyba?: string; heslo?: string }> }) {
  const { ok, chyba, heslo } = await searchParams;
  const { supa, me } = await requireStaff();
  const { data } = await supa.from('staff').select('away_until, branch:branches(name)').eq('id', me.id).maybeSingle();
  const { data: prof } = await supa
    .from('staff_profiles')
    .select('phone, birth_date, billing_name, ico, dic, ic_dph, address, zip, city, past_closed_cases, position, supervisor_id, commission_pct, photo_path')
    .eq('staff_id', me.id)
    .maybeSingle();
  const isBrokerOrAdmin = me.role === 'broker' || me.role === 'admin';
  const career = isBrokerOrAdmin ? (((await supa.rpc('career_status', { p_staff: me.id })).data ?? [])[0] as CareerStatus | undefined) ?? null : null;
  const photoPath = (prof?.photo_path as string | null) ?? null;
  const photoUrl = photoPath ? (await signedUrls(STAFF_PHOTO_BUCKET, [photoPath])).get(photoPath) ?? null : null;
  let supervisorName: string | null = null;
  if (prof?.supervisor_id) {
    const { data: sup } = await supa.from('staff').select('full_name').eq('id', prof.supervisor_id).maybeSingle();
    supervisorName = (sup?.full_name as string | undefined) ?? null;
  }
  const { data: pushRows } = await supa.from('push_subscriptions').select('endpoint, on_lead, on_match, on_morning, on_dm, on_chat').order('created_at');
  const { data: feedRow } = me.role === 'broker' || me.role === 'admin' ? await supa.from('calendar_feeds').select('token').maybeSingle() : { data: null };
  const googleOn = (me.role === 'broker' || me.role === 'admin') && googleConfigured() && sealAvailable();
  const { data: gLink } = googleOn ? await supa.from('google_calendar_links').select('last_sync_at, last_error').maybeSingle() : { data: null };
  const legacyDeals = isBrokerOrAdmin ? await loadLegacyDeals(supa, me.id) : [];
  const awayUntil = (data?.away_until as string | null) ?? null;
  const branch = data?.branch as { name: string } | { name: string }[] | null | undefined;
  const branchName = Array.isArray(branch) ? branch[0]?.name : branch?.name;

  return (
    <>
      <PageTitle lead={`${me.fullName} · ${ROLE_LABEL[me.role]}${branchName ? ` · pobočka ${branchName}` : ''}`}>Môj účet</PageTitle>
      <Flash ok={ok} error={chyba} />

      {heslo && (
        <p className="mb-4 rounded-xl border border-subtle bg-white px-4 py-3">Nastavte si heslo, ktorým sa budete prihlasovať. Potom môžete pokračovať do CRM.</p>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        {me.role === 'broker' && (
          <section className="rounded-2xl border border-subtle bg-white p-5 shadow-card" aria-labelledby="dostupnost">
            <h2 id="dostupnost" className="text-xl font-semibold">Moja dostupnosť</h2>
            <p className="mt-1 text-muted">
              Teraz: <strong className="text-green-950">{AVAILABILITY_LABEL[me.availability] ?? me.availability}</strong>
              {me.availability === 'away' && awayUntil ? ` do ${dateSk(awayUntil)}` : ''}.
              {' '}Kým ste neprítomný, nové ocenenia z vašej pobočky idú kolegom alebo do záložnej pobočky.
            </p>
            {me.availability === 'inactive' ? (
              <p className="mt-3 text-muted">Váš účet je dlhodobo neaktívny. Zmeniť to môže admin.</p>
            ) : (
              <form action={setMyAvailability} className="mt-4 space-y-4">
                <fieldset className="space-y-2">
                  <legend className="mb-1.5 text-base font-medium">Stav</legend>
                  <label className="flex min-h-11 items-center gap-3">
                    <input type="radio" name="availability" value="available" defaultChecked={me.availability !== 'away'} className="size-5 shrink-0" />
                    Dostupný, dostávam ocenenia
                  </label>
                  <label className="flex min-h-11 items-center gap-3">
                    <input type="radio" name="availability" value="away" defaultChecked={me.availability === 'away'} className="size-5 shrink-0" />
                    Neprítomný (dovolenka, PN)
                  </label>
                </fieldset>
                <div>
                  <label htmlFor="away_until" className="mb-1.5 block text-base font-medium">Vrátim sa (pri neprítomnosti)</label>
                  <input id="away_until" name="away_until" type="date" defaultValue={awayUntil ?? ''} className={inputStyles} />
                </div>
                <Button type="submit">Uložiť dostupnosť</Button>
              </form>
            )}
            <p className="mt-4 text-base text-muted">Rozpracované nábory pred neprítomnosťou odovzdajte kolegovi v detaile náboru.</p>
          </section>
        )}

        <section className="rounded-2xl border border-subtle bg-white p-5 shadow-card md:col-span-2" aria-labelledby="udaje">
          <h2 id="udaje" className="text-xl font-semibold">Moje údaje</h2>
          <p className="mt-1 text-muted">
            Pozícia: <strong className="text-green-950">{(prof?.position as string | null) ?? 'zatiaľ nezadaná'}</strong>
            {supervisorName ? ` · nadriadený: ${supervisorName}` : ''}
            {prof?.commission_pct != null ? ` · percento: ${String(prof.commission_pct).replace('.', ',')} %` : ''}.
            {' '}{isBrokerOrAdmin && <span>{careerSentence(career)}</span>}
            {' '}Pozíciu, nadriadeného a percento nastavuje admin. Osobné a fakturačné údaje vidíte len vy a admin.
          </p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2"><StaffPhoto id={me.id} name={me.fullName} url={photoUrl} removeAction={removeStaffPhoto} /></div>
          <form action={saveMyProfile} className="mt-4 grid gap-4 sm:grid-cols-2">
            <StaffProfileFields prefix="me" v={{ full_name: me.fullName, email: me.email, ...(prof as Partial<ProfileValues> | null) }} />
            <div className="sm:col-span-2"><Button type="submit">Uložiť údaje</Button></div>
          </form>
        </section>

        <section className="rounded-2xl border border-subtle bg-white p-5 shadow-card" aria-labelledby="heslo">
          <h2 id="heslo" className="text-xl font-semibold">{heslo ? 'Nastaviť heslo' : 'Zmeniť heslo'}</h2>
          <form action={setPassword} className="mt-4 space-y-4">
            <div>
              <label htmlFor="password" className="mb-1.5 block text-base font-medium">Nové heslo (aspoň 10 znakov)</label>
              <input id="password" name="password" type="password" autoComplete="new-password" required minLength={10} maxLength={72} className={inputStyles} />
            </div>
            <div>
              <label htmlFor="confirm" className="mb-1.5 block text-base font-medium">Nové heslo ešte raz</label>
              <input id="confirm" name="confirm" type="password" autoComplete="new-password" required minLength={10} maxLength={72} className={inputStyles} />
            </div>
            <Button type="submit">Uložiť heslo</Button>
          </form>
        </section>

        <PushSettings publicKey={pushPublicKey()} subs={(pushRows ?? []) as PushSub[]} />

        {(me.role === 'broker' || me.role === 'admin') && <CalendarFeed token={(feedRow?.token as string | undefined) ?? null} />}

        {googleOn && <GoogleCalendarSync link={(gLink as GoogleLinkState | null) ?? null} />}

        <LegacyDeals deals={legacyDeals} who="me" />

        <section className="rounded-2xl border border-subtle bg-white p-5 shadow-card md:col-span-2" aria-labelledby="export">
          <h2 id="export" className="text-xl font-semibold">Export mojich dát</h2>
          <p className="mt-1 text-muted">Jeden ZIP s tabuľkami (CSV): vaši klienti, poznámky, dopyty, nábory a obchody, termíny, inzeráty, úlohy a pohyby provízií. Len to, čo patrí vám. Obsahuje osobné údaje klientov, uložte ho bezpečne.</p>
          <a href="/crm/ucet/export/" download className="mt-4 inline-flex min-h-11 items-center rounded-xl border-2 border-green-950 bg-white px-4 font-semibold hover:bg-green-50">Stiahnuť export (ZIP)</a>
        </section>
      </div>
    </>
  );
}
