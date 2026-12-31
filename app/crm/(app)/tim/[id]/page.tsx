import { careerSentence, type CareerStatus } from '@/lib/crm/career';
import type { Metadata } from 'next';
import Link from '@/components/crm-link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { requireStaff } from '@/lib/crm/session';
import { Flash, PageTitle, mailHref } from '@/components/crm-ui';
import { Button } from '@/components/ui/button';
import { inputStyles } from '@/components/ui/field';
import { AVAILABILITY_LABEL, ROLE_LABEL, isRole } from '@/lib/crm/nav';
import { removeStaffPhoto, saveStaffProfile, setStaffManager, updateStaff } from '../../../actions';
import { StaffPhoto } from '@/components/staff-photo';
import { StaffProfileFields } from '@/components/staff-profile-fields';
import { signedUrls } from '@/lib/crm/service';
import { STAFF_PHOTO_BUCKET, supervisorChoices } from '@/lib/crm/profile';
import { userStatus, USER_STATUS_LABEL } from '@/lib/crm/users';
import { LegacyDeals } from '@/components/legacy-deals';
import { loadLegacyDeals } from '@/lib/crm/legacy-deals';

export const metadata: Metadata = { title: 'Používateľ' };
export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Member { id: string; full_name: string; email: string; role: string; branch_id: string | null; availability: string; away_until: string | null; active: boolean }
interface Profile {
  staff_id: string; phone: string | null; birth_date: string | null; billing_name: string | null; ico: string | null; dic: string | null;
  ic_dph: string | null; address: string | null; zip: string | null; city: string | null; past_closed_cases: number; is_manager: boolean;
  photo_path: string | null; position: string | null; supervisor_id: string | null; commission_pct: number | null;
}

export default async function UserDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; chyba?: string }> }) {
  const { id: rawId } = await params;
  const id = rawId.toLowerCase();
  if (!UUID.test(id)) notFound();
  const { ok, chyba } = await searchParams;
  const { supa, me } = await requireStaff('admin');
  const [{ data: staffRows }, { data: profileRows }, { data: branchRows }, { data: open }] = await Promise.all([
    supa.from('staff').select('id, full_name, email, role, branch_id, availability, away_until, active').order('full_name'),
    supa.from('staff_profiles').select('staff_id, phone, birth_date, billing_name, ico, dic, ic_dph, address, zip, city, past_closed_cases, is_manager, photo_path, position, supervisor_id, commission_pct'),
    supa.from('branches').select('id, name').eq('active', true).order('name'),
    supa.from('mandates').select('broker_id').eq('status', 'aktivny').eq('broker_id', id),
  ]);
  const all = (staffRows ?? []) as Member[];
  const m = all.find((s) => s.id === id);
  if (!m) notFound();
  const profiles = (profileRows ?? []) as Profile[];
  const prof = profiles.find((p) => p.staff_id === id);
  const branches = (branchRows ?? []) as { id: string; name: string }[];
  const supervisorOf = new Map<string, string | null>(profiles.map((p) => [p.staff_id, p.supervisor_id]));
  const photoUrl = prof?.photo_path ? (await signedUrls(STAFF_PHOTO_BUCKET, [prof.photo_path])).get(prof.photo_path) ?? null : null;
  const career = m.role === 'broker' || m.role === 'admin' ? (((await supa.rpc('career_status', { p_staff: id })).data ?? [])[0] as CareerStatus | undefined) ?? null : null;
  const busy = (open ?? []).length;
  const self = m.id === me.id;
  const back = `/crm/tim/${id}/`;

  return (
    <>
      <Link href="/crm/tim/" className="mb-2 inline-flex min-h-11 items-center gap-2 font-medium text-green-700 underline-offset-4 hover:underline"><ArrowLeft aria-hidden className="size-5" /> Používatelia</Link>
      <PageTitle lead={`${isRole(m.role) ? ROLE_LABEL[m.role] : m.role} · ${USER_STATUS_LABEL[userStatus(m)]} · ${AVAILABILITY_LABEL[m.availability] ?? m.availability}`}>{m.full_name}{self ? ' (vy)' : ''}</PageTitle>
      <Flash ok={ok} error={chyba} />
      <p className="mb-4 text-muted">E-mail: <a href={mailHref(m.email)} className="text-green-700 underline">{m.email}</a></p>
      {(m.role === 'broker' || m.role === 'admin') && <p className="mb-4"><strong>Kariérny stav:</strong> {careerSentence(career)} Obchody z minulosti zadáte nižšie v osobných údajoch.</p>}

      <section className="mb-6 rounded-2xl border border-subtle bg-white p-5 shadow-card" aria-labelledby="ucet">
        <h2 id="ucet" className="text-xl font-semibold">Účet, rola a dostupnosť</h2>
        <form action={updateStaff} className="mt-4 grid gap-4 sm:grid-cols-2">
          <input type="hidden" name="id" value={m.id} />
          <input type="hidden" name="back" value={back} />
          <div>
            <label htmlFor="role" className="mb-1.5 block text-base font-medium">Rola</label>
            <select id="role" name="role" required defaultValue={m.role} className={inputStyles}>
              <option value="broker">Maklér</option><option value="admin">Admin</option><option value="finance">Financie</option><option value="lawyer">Právnik</option>
            </select>
          </div>
          <div>
            <label htmlFor="branch" className="mb-1.5 block text-base font-medium">Pobočka</label>
            <select id="branch" name="branch" defaultValue={m.branch_id ?? ''} className={inputStyles}>
              <option value="">Bez pobočky (admin, financie, právnik)</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="availability" className="mb-1.5 block text-base font-medium">Dostupnosť</label>
            <select id="availability" name="availability" defaultValue={m.availability} className={inputStyles}>
              <option value="available">Dostupný (dostáva ocenenia)</option>
              <option value="away">Neprítomný do dátumu</option>
              <option value="inactive">Neaktívny (dlhodobo mimo, nedostáva ocenenia)</option>
            </select>
          </div>
          <div>
            <label htmlFor="until" className="mb-1.5 block text-base font-medium">Návrat (pri neprítomnosti)</label>
            <input id="until" name="away_until" type="date" defaultValue={m.away_until ?? ''} className={inputStyles} />
          </div>
          <label className="flex min-h-11 items-center gap-3 sm:col-span-2">
            <input type="checkbox" name="active" value="1" defaultChecked={m.active} disabled={self} className="size-5 shrink-0" />
            Účet je aktívny (vypnutý účet sa do CRM neprihlási)
            {self && <input type="hidden" name="active" value="1" />}
          </label>
          {busy > 0 && <p className="text-base text-muted sm:col-span-2">Pred vypnutím účtu alebo zmenou pobočky odovzdajte jeho aktívne nábory ({busy}) kolegovi: Nábory, detail náboru, Odovzdať.</p>}
          <div className="sm:col-span-2"><Button type="submit" variant="secondary">Uložiť zmeny</Button></div>
        </form>
      </section>

      <section className="rounded-2xl border border-subtle bg-white p-5 shadow-card" aria-labelledby="karta">
        <h2 id="karta" className="text-xl font-semibold">Karta používateľa</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2"><StaffPhoto id={m.id} name={m.full_name} url={photoUrl} removeAction={removeStaffPhoto} back={back} /></div>
        {m.role === 'broker' && (
          <form action={setStaffManager} className="mt-4 flex flex-wrap items-center gap-4">
            <input type="hidden" name="id" value={m.id} />
            <input type="hidden" name="back" value={back} />
            <label className="flex min-h-11 items-center gap-3">
              <input type="checkbox" name="manager" value="1" defaultChecked={prof?.is_manager ?? false} className="size-5 shrink-0" />
              Manažér, vidí všetky transakcie
            </label>
            <Button type="submit" variant="secondary">Uložiť</Button>
          </form>
        )}
        <form action={saveStaffProfile} className="mt-4 grid gap-4 sm:grid-cols-2">
          <input type="hidden" name="id" value={m.id} />
          <input type="hidden" name="back" value={back} />
          <div>
            <label htmlFor="pos" className="mb-1.5 block text-base font-medium">Pozícia v hierarchii</label>
            <input id="pos" name="position" defaultValue={prof?.position ?? ''} maxLength={80} placeholder="napr. Riaditeľ pobočky, Senior maklér" className={inputStyles} />
          </div>
          <div>
            <label htmlFor="sup" className="mb-1.5 block text-base font-medium">Nadriadený</label>
            <select id="sup" name="supervisor" defaultValue={prof?.supervisor_id ?? ''} className={inputStyles}>
              <option value="">-- Bez nadriadeného --</option>
              {supervisorChoices(all.filter((s) => s.active), supervisorOf, m.id).map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="pct" className="mb-1.5 block text-base font-medium">Percento makléra (%)</label>
            <input id="pct" name="pct" inputMode="decimal" defaultValue={prof?.commission_pct != null ? String(prof.commission_pct).replace('.', ',') : ''} placeholder="napr. 60" className={inputStyles} />
          </div>
          <p className="self-end text-base text-muted">Ak je percento vyplnené (1 až 70), použije sa namiesto podielu z kariérnej úrovne pri novom zaúčtovaní provízie. Už zaúčtované sa nemenia.</p>
          <StaffProfileFields prefix="p" v={{ full_name: m.full_name, email: m.email, ...prof }} />
          <div className="sm:col-span-2"><Button type="submit">Uložiť kartu</Button></div>
        </form>
      </section>

      <div className="mt-6"><LegacyDeals deals={await loadLegacyDeals(supa, id)} who="other" /></div>
    </>
  );
}
