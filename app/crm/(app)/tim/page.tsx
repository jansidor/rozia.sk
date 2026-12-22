import type { Metadata } from 'next';
import { requireStaff } from '@/lib/crm/session';
import { Empty, Flash, PageTitle, mailHref } from '@/components/crm-ui';
import { Button } from '@/components/ui/button';
import { inputStyles } from '@/components/ui/field';
import { AVAILABILITY_LABEL, ROLE_LABEL, isRole } from '@/lib/crm/nav';
import { inviteStaff, removeStaffPhoto, saveStaffProfile, setStaffManager, updateStaff } from '../../actions';
import { StaffPhoto } from '@/components/staff-photo';
import { signedUrls } from '@/lib/crm/service';
import { STAFF_PHOTO_BUCKET } from '@/lib/crm/profile';
import { StaffProfileFields } from '@/components/staff-profile-fields';
import { hierarchyDepth, supervisorChoices } from '@/lib/crm/profile';

export const metadata: Metadata = { title: 'Používatelia' };

interface Member {
  id: string; full_name: string; email: string; role: string; branch_id: string | null;
  availability: string; away_until: string | null; active: boolean;
}
interface Branch { id: string; name: string }
interface Profile {
  staff_id: string; phone: string | null; birth_date: string | null; billing_name: string | null; ico: string | null; dic: string | null;
  ic_dph: string | null; address: string | null; zip: string | null; city: string | null; past_closed_cases: number; is_manager: boolean;
  photo_path: string | null; position: string | null; supervisor_id: string | null; commission_pct: number | null;
}

function RoleSelect({ id, value }: { id: string; value?: string }) {
  return (
    <select id={id} name="role" required defaultValue={value ?? 'broker'} className={inputStyles}>
      <option value="broker">Maklér</option>
      <option value="admin">Admin</option>
      <option value="finance">Financie</option>
      <option value="lawyer">Právnik</option>
    </select>
  );
}

function BranchSelect({ id, value, branches }: { id: string; value?: string | null; branches: Branch[] }) {
  return (
    <select id={id} name="branch" defaultValue={value ?? ''} className={inputStyles}>
      <option value="">Bez pobočky (admin, financie, právnik)</option>
      {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
    </select>
  );
}

export default async function Team({ searchParams }: { searchParams: Promise<{ ok?: string; chyba?: string }> }) {
  const { ok, chyba } = await searchParams;
  const { supa, me } = await requireStaff('admin');
  const [{ data: staff, error }, { data: branchRows }, { data: open }, { data: profileRows }] = await Promise.all([
    supa.from('staff').select('id, full_name, email, role, branch_id, availability, away_until, active').order('active', { ascending: false }).order('full_name'),
    supa.from('branches').select('id, name').eq('active', true).order('name'),
    supa.from('mandates').select('broker_id').eq('status', 'aktivny'),
    supa.from('staff_profiles').select('staff_id, phone, birth_date, billing_name, ico, dic, ic_dph, address, zip, city, past_closed_cases, is_manager, photo_path, position, supervisor_id, commission_pct'),
  ]);
  const profiles = new Map(((profileRows ?? []) as Profile[]).map((p) => [p.staff_id, p]));
  const photoPaths = [...profiles.values()].flatMap((p) => (p.photo_path ? [p.photo_path] : []));
  const photoUrls = await signedUrls(STAFF_PHOTO_BUCKET, photoPaths);
  const supervisorOf = new Map<string, string | null>([...profiles].map(([id, p]) => [id, p.supervisor_id]));
  // Poradie podľa hierarchie: najprv tí bez nadriadeného, potom podriadení pod svojím nadriadeným.
  const raw = (staff ?? []) as Member[];
  const members: Member[] = [];
  const placed = new Set<string>();
  const place = (parent: string | null, guard = 0) => {
    for (const m of raw) {
      if (placed.has(m.id) || (supervisorOf.get(m.id) ?? null) !== parent) continue;
      placed.add(m.id); members.push(m);
      if (guard < 20) place(m.id, guard + 1);
    }
  };
  place(null);
  for (const m of raw) if (!placed.has(m.id)) members.push(m);
  const nameOf = new Map(raw.map((m) => [m.id, m.full_name]));
  const branches = (branchRows ?? []) as Branch[];
  const branchName = new Map(branches.map((b) => [b.id, b.name]));
  const openCount = new Map<string, number>();
  for (const m of (open ?? []) as { broker_id: string | null }[]) if (m.broker_id) openCount.set(m.broker_id, (openCount.get(m.broker_id) ?? 0) + 1);

  return (
    <>
      <PageTitle lead="Používatelia s pozíciou v hierarchii, nadriadeným a percentom. Pozvánky, role, pobočky a dostupnosť. Každá zmena sa zapíše do auditu.">Používatelia</PageTitle>
      <Flash ok={ok} error={chyba ?? (error ? 'Zoznam sa nepodarilo načítať.' : undefined)} />

      <details className="mb-6 rounded-2xl border border-subtle bg-white p-5 shadow-card">
        <summary className="min-h-11 cursor-pointer content-center text-lg font-semibold">Pozvať nového kolegu</summary>
        <form action={inviteStaff} className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="inv-name" className="mb-1.5 block text-base font-medium">Meno a priezvisko</label>
            <input id="inv-name" name="full_name" required maxLength={120} autoComplete="off" className={inputStyles} />
          </div>
          <div>
            <label htmlFor="inv-email" className="mb-1.5 block text-base font-medium">Pracovný e-mail</label>
            <input id="inv-email" name="email" type="email" required maxLength={254} autoComplete="off" className={inputStyles} />
          </div>
          <div>
            <label htmlFor="inv-role" className="mb-1.5 block text-base font-medium">Rola</label>
            <RoleSelect id="inv-role" />
          </div>
          <div>
            <label htmlFor="inv-branch" className="mb-1.5 block text-base font-medium">Pobočka (maklér ju musí mať)</label>
            <BranchSelect id="inv-branch" branches={branches} />
          </div>
          <div className="sm:col-span-2">
            <Button type="submit">Poslať pozvánku</Button>
            <p className="mt-2 text-base text-muted">Kolega dostane e-mail s odkazom, cez ktorý si nastaví heslo. Odkaz platí obmedzený čas.</p>
          </div>
        </form>
      </details>

      {members.length === 0 ? (
        <Empty>Zatiaľ tu nie je žiadny používateľ.</Empty>
      ) : (
        <ul className="space-y-3">
          {members.map((m) => {
            const busy = openCount.get(m.id) ?? 0;
            const self = m.id === me.id;
            const prof = profiles.get(m.id);
            const depth = hierarchyDepth(m.id, supervisorOf);
            return (
              <li key={m.id} style={{ marginLeft: `${Math.min(depth, 4) * 1.25}rem` }} className={`rounded-2xl border border-subtle bg-white p-4 shadow-card ${m.active ? '' : 'opacity-75'}`}>
                <p className="text-lg font-semibold">
                  {m.full_name}{self ? ' (vy)' : ''}
                  {!m.active && <span className="ml-2 text-base font-medium text-danger">vypnutý účet</span>}
                </p>
                <p className="text-muted">
                  {isRole(m.role) ? ROLE_LABEL[m.role] : m.role}
                  {m.branch_id ? ` · ${branchName.get(m.branch_id) ?? 'pobočka'}` : ''}
                  {' · '}{AVAILABILITY_LABEL[m.availability] ?? m.availability}{m.availability === 'away' && m.away_until ? ` do ${m.away_until}` : ''}
                  {m.role === 'broker' ? ` · aktívne nábory: ${busy}` : ''}
                  {' · '}<a href={mailHref(m.email)} className="text-green-700 underline">{m.email}</a>
                </p>
                <p className="text-muted">
                  Pozícia: {prof?.position ?? 'nezadaná'}
                  {prof?.supervisor_id ? ` · nadriadený: ${nameOf.get(prof.supervisor_id) ?? '?'}` : ''}
                  {prof?.commission_pct != null ? ` · percento: ${String(prof.commission_pct).replace('.', ',')} %` : ''}
                  {prof?.is_manager ? ' · manažér' : ''}
                </p>
                <details className="mt-2">
                  <summary className="min-h-11 cursor-pointer content-center font-medium text-green-700">Upraviť</summary>
                  <form action={updateStaff} className="mt-3 grid gap-4 sm:grid-cols-2">
                    <input type="hidden" name="id" value={m.id} />
                    <div>
                      <label htmlFor={`role-${m.id}`} className="mb-1.5 block text-base font-medium">Rola</label>
                      <RoleSelect id={`role-${m.id}`} value={m.role} />
                    </div>
                    <div>
                      <label htmlFor={`branch-${m.id}`} className="mb-1.5 block text-base font-medium">Pobočka</label>
                      <BranchSelect id={`branch-${m.id}`} value={m.branch_id} branches={branches} />
                    </div>
                    <div>
                      <label htmlFor={`av-${m.id}`} className="mb-1.5 block text-base font-medium">Dostupnosť</label>
                      <select id={`av-${m.id}`} name="availability" defaultValue={m.availability} className={inputStyles}>
                        <option value="available">Dostupný (dostáva ocenenia)</option>
                        <option value="away">Neprítomný do dátumu</option>
                        <option value="inactive">Neaktívny (dlhodobo mimo, nedostáva ocenenia)</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor={`until-${m.id}`} className="mb-1.5 block text-base font-medium">Návrat (pri neprítomnosti)</label>
                      <input id={`until-${m.id}`} name="away_until" type="date" defaultValue={m.away_until ?? ''} className={inputStyles} />
                    </div>
                    <label className="flex min-h-11 items-center gap-3 sm:col-span-2">
                      <input type="checkbox" name="active" value="1" defaultChecked={m.active} disabled={self} className="size-5 shrink-0" />
                      Účet je aktívny (vypnutý účet sa do CRM neprihlási)
                      {self && <input type="hidden" name="active" value="1" />}
                    </label>
                    {busy > 0 && (
                      <p className="text-base text-muted sm:col-span-2">Pred vypnutím účtu alebo zmenou pobočky odovzdajte jeho aktívne nábory ({busy}) kolegovi: Nábory, detail náboru, Odovzdať.</p>
                    )}
                    <div className="sm:col-span-2"><Button type="submit" variant="secondary">Uložiť zmeny</Button></div>
                  </form>
                </details>
                <details className="mt-1">
                  <summary className="min-h-11 cursor-pointer content-center font-medium text-green-700">Karta používateľa: hierarchia, osobné a fakturačné údaje</summary>
                  <div className="mt-3 grid gap-4 sm:grid-cols-2"><StaffPhoto id={m.id} name={m.full_name} url={prof?.photo_path ? photoUrls.get(prof.photo_path) ?? null : null} removeAction={removeStaffPhoto} /></div>
                  {m.role === 'broker' && (
                    <form action={setStaffManager} className="mt-3 flex flex-wrap items-center gap-4">
                      <input type="hidden" name="id" value={m.id} />
                      <label className="flex min-h-11 items-center gap-3">
                        <input type="checkbox" name="manager" value="1" defaultChecked={prof?.is_manager ?? false} className="size-5 shrink-0" />
                        Manažér, vidí všetky transakcie
                      </label>
                      <Button type="submit" variant="secondary">Uložiť</Button>
                    </form>
                  )}
                  <form action={saveStaffProfile} className="mt-3 grid gap-4 sm:grid-cols-2">
                    <input type="hidden" name="id" value={m.id} />
                    <div>
                      <label htmlFor={`pos-${m.id}`} className="mb-1.5 block text-base font-medium">Pozícia v hierarchii</label>
                      <input id={`pos-${m.id}`} name="position" defaultValue={prof?.position ?? ''} maxLength={80} placeholder="napr. Riaditeľ pobočky, Senior maklér" className={inputStyles} />
                    </div>
                    <div>
                      <label htmlFor={`sup-${m.id}`} className="mb-1.5 block text-base font-medium">Nadriadený</label>
                      <select id={`sup-${m.id}`} name="supervisor" defaultValue={prof?.supervisor_id ?? ''} className={inputStyles}>
                        <option value="">-- Bez nadriadeného --</option>
                        {supervisorChoices(raw.filter((s) => s.active), supervisorOf, m.id).map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
                      </select>
                    </div>
                    <div>
                      <label htmlFor={`pct-${m.id}`} className="mb-1.5 block text-base font-medium">Percento makléra (%)</label>
                      <input id={`pct-${m.id}`} name="pct" inputMode="decimal" defaultValue={prof?.commission_pct != null ? String(prof.commission_pct).replace('.', ',') : ''} placeholder="napr. 60" className={inputStyles} />
                    </div>
                    <p className="self-end text-base text-muted">Ak je percento vyplnené (1 až 70), použije sa namiesto pásma 60/70 % pri novom zaúčtovaní provízie. Už zaúčtované sa nemenia.</p>
                    <StaffProfileFields prefix={`p-${m.id}`} v={{ full_name: m.full_name, email: m.email, ...prof }} />
                    <div className="sm:col-span-2"><Button type="submit" variant="secondary">Uložiť kartu</Button></div>
                  </form>
                </details>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
