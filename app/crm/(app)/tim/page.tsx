import type { Metadata } from 'next';
import { fetchAll } from '@/lib/crm/fetch-all';
import Link from '@/components/crm-link';
import { Download, Pencil, ScanSearch, Search, Trash2, UserPlus } from 'lucide-react';
import { requireStaff } from '@/lib/crm/session';
import { Empty, Flash, PageTitle } from '@/components/crm-ui';
import { Button } from '@/components/ui/button';
import { inputStyles } from '@/components/ui/field';
import { ConfirmSubmit } from '@/components/confirm-submit';
import { ROLE_LABEL } from '@/lib/crm/nav';
import { deactivateStaff, inviteStaff } from '../../actions';
import { signedUrls } from '@/lib/crm/service';
import { STAFF_PHOTO_BUCKET } from '@/lib/crm/profile';
import type { CareerStatus } from '@/lib/crm/career';
import {
  USER_PAGE_SIZES, USER_STATUS_LABEL, buildUserRows, filterUsers, parseUserFilters, usersHref, type ProfileRaw, type StaffRaw, type UserStatus,
} from '@/lib/crm/users';
import { TONE } from '@/lib/crm/tone';

export const metadata: Metadata = { title: 'Používatelia' };
export const dynamic = 'force-dynamic';

interface Branch { id: string; name: string }

const STATUS_STYLE: Record<UserStatus, string> = {
  aktivny: TONE.emerald.badge, nepritomny: TONE.amber.badge,
  neaktivny: TONE.slate.badge, vypnuty: TONE.rose.badge,
};

export default async function Team({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const f = parseUserFilters(sp);
  const { supa, me } = await requireStaff('admin');
  const yearAgo = new Date(Date.now() - 365 * 86_400_000).toISOString();
  const [{ data: staff, error }, { data: profileRows }, { data: branchRows }, { data: gciRows }] = await Promise.all([
    supa.from('staff').select('id, full_name, email, role, branch_id, availability, away_until, active, created_at').order('full_name').limit(1000),
    supa.from('staff_profiles').select('staff_id, phone, billing_name, photo_path, position, supervisor_id, commission_pct, is_manager'),
    supa.from('branches').select('id, name').eq('active', true).order('name'),
    fetchAll(() => supa.from('deal_commissions').select('broker_id, gross').gte('closed_at', yearAgo).order('mandate_id')),
  ]);
  const gci = new Map<string, number>();
  for (const r of (gciRows ?? []) as { broker_id: string; gross: number }[]) gci.set(r.broker_id, (gci.get(r.broker_id) ?? 0) + Number(r.gross));
  // Kariérny stav všetkých naraz (jedna funkcia career_status_many, 0075); predtým jedno volanie na každého zamestnanca.
  const careerIds = ((staff ?? []) as StaffRaw[]).filter((x) => x.role === 'broker' || x.role === 'admin').map((x) => x.id);
  const many = careerIds.length ? await supa.rpc('career_status_many', { p_staff: careerIds }) : { data: [], error: null };
  const careers = new Map<string, CareerStatus | null>(careerIds.map((id) => [id, null]));
  if (!many.error) {
    for (const { staff_id, ...c } of (many.data ?? []) as (CareerStatus & { staff_id: string })[]) careers.set(staff_id, c);
  } else {
    // Kým migrácia 0075 nebeží, ide to po jednom ako predtým.
    await Promise.all(careerIds.map(async (id) => {
      careers.set(id, (((await supa.rpc('career_status', { p_staff: id })).data ?? [])[0] as CareerStatus | undefined) ?? null);
    }));
  }
  const all = buildUserRows((staff ?? []) as StaffRaw[], (profileRows ?? []) as ProfileRaw[], gci, careers);
  const branches = (branchRows ?? []) as Branch[];
  const branchName = new Map(branches.map((b) => [b.id, b.name]));
  const positions = [...new Set(all.map((r) => r.position))].sort((a, b) => a.localeCompare(b, 'sk'));
  const rows = filterUsers(all, f);
  const pages = Math.max(1, Math.ceil(rows.length / f.n));
  const page = Math.min(f.p, pages);
  const shown = rows.slice((page - 1) * f.n, page * f.n);
  const thumbs = await signedUrls(STAFF_PHOTO_BUCKET, shown.flatMap((r) => (r.photoPath ? [r.photoPath] : [])));
  const th = 'px-2 py-3 text-left text-base font-semibold uppercase text-muted';
  const icon = 'grid size-11 place-items-center rounded-full text-green-950 hover:bg-green-50';

  return (
    <>
      <PageTitle lead="Všetci používatelia Rozie: pozícia, pobočka, percento a kontakt. Každá zmena sa zapíše do auditu.">Používatelia</PageTitle>
      <Flash ok={sp.ok} error={sp.chyba ?? (error ? 'Zoznam sa nepodarilo načítať.' : undefined)} />

      <form method="get" action="/crm/tim/" role="search" className="rounded-2xl border border-subtle bg-white p-5 shadow-card">
        <h2 className="mb-3 text-xl font-semibold">Filter záznamov</h2>
        <div className="grid gap-3 md:grid-cols-3">
          <label className="block"><span className="sr-only">Pozícia</span>
            <select name="pozicia" defaultValue={f.pozicia} className={inputStyles}>
              <option value="">Pozícia</option>
              {positions.map((p) => <option key={p} value={p}>{p}</option>)}
            </select></label>
          <label className="block"><span className="sr-only">Pobočka</span>
            <select name="pobocka" defaultValue={f.pobocka} className={inputStyles}>
              <option value="">Pobočka</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select></label>
          <label className="block"><span className="sr-only">Stav</span>
            <select name="stav" defaultValue={f.stav} className={inputStyles}>
              <option value="">Stav</option>
              {(Object.keys(USER_STATUS_LABEL) as UserStatus[]).map((s) => <option key={s} value={s}>{USER_STATUS_LABEL[s]}</option>)}
            </select></label>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <label className="block"><span className="sr-only">Počet záznamov</span>
            <select name="n" defaultValue={String(f.n)} className={`${inputStyles} !w-24`}>{USER_PAGE_SIZES.map((s) => <option key={s} value={s}>{s}</option>)}</select></label>
          <label className="relative w-full sm:w-72">
            <span className="sr-only">Hľadať používateľa</span>
            <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-muted" />
            <input name="q" defaultValue={f.q} placeholder="Hľadať používateľa" className={`${inputStyles} pl-10`} />
          </label>
          <button type="submit" className="min-h-11 rounded-xl border-2 border-green-950 bg-white px-4 font-semibold hover:bg-green-50">Použiť</button>
          <Link prefetch={false} href={usersHref(f, { n: 10, p: 1 }, '/crm/tim/csv/')} className="ml-auto inline-flex min-h-11 items-center gap-2 rounded-xl border border-control bg-white px-4 font-medium hover:bg-green-50">
            <Download aria-hidden className="size-5" /> Export
          </Link>
          <a href="#pridat" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-green-950 px-4 font-semibold text-white hover:bg-green-900">
            <UserPlus aria-hidden className="size-5" /> Pridať používateľa
          </a>
        </div>
      </form>

      <div className="scroll-hint mt-4 overflow-x-auto rounded-2xl border border-subtle bg-white shadow-card">
        <table className="tabular cards-sm w-full md:min-w-[60rem] text-left">
          <thead className="border-b border-subtle">
            <tr>
              <th scope="col" className={th}>Meno</th><th scope="col" className={th}>Názov firmy / SZČO</th><th scope="col" className={th}>Pobočka</th>
              <th scope="col" className={th}>Pozícia</th><th scope="col" className={th}>Úroveň</th><th scope="col" className={th}>Kontakt</th>
              <th scope="col" className={th}>Stav</th><th scope="col" className={th}>Akcie</th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <tr><td colSpan={8} className="px-4 py-6 text-center text-muted">
                {f.q || f.pozicia || f.pobocka || f.stav ? <>Pre tento filter nič nemáme. <Link className="text-green-700 underline" href="/crm/tim/">Zrušiť filter</Link></> : 'Zatiaľ tu nie je žiadny používateľ.'}
              </td></tr>
            ) : shown.map((r) => {
              const thumb = r.photoPath ? thumbs.get(r.photoPath) : undefined;
              const self = r.id === me.id;
              return (
                <tr key={r.id} className={`border-t border-subtle align-middle ${r.status === 'vypnuty' ? 'opacity-75' : ''}`}>
                  <td data-label="Meno" className="px-2 py-3">
                    <div className="flex items-center gap-3">
                      {thumb
                        // eslint-disable-next-line @next/next/no-img-element
                        ? <img src={thumb} alt="" loading="lazy" className="size-11 shrink-0 rounded-full object-cover" />
                        : <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-full bg-green-500 font-bold text-green-950">{r.name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('')}</span>}
                      <div>
                        <Link href={`/crm/tim/${r.id}/`} className="font-semibold underline-offset-4 hover:underline">{r.name}{self ? ' (vy)' : ''}</Link>
                        <span className="mt-0.5 flex flex-wrap gap-1.5">
                          <span className="rounded-md bg-green-50 px-1.5 text-base font-semibold text-green-950">{r.code}</span>
                          {r.isAdmin && <span className="rounded-md bg-info-bg px-1.5 text-base font-semibold text-info">Admin</span>}
                          {r.isManager && <span className="rounded-md bg-info-bg px-1.5 text-base font-semibold text-info">Manažér</span>}
                        </span>
                      </div>
                    </div>
                  </td>
                  <td data-label="Názov firmy / SZČO" className="px-2 py-3">{r.company ?? ''}</td>
                  <td data-label="Pobočka" className="px-2 py-3">{r.branchId ? branchName.get(r.branchId) ?? '–' : '–'}</td>
                  <td data-label="Pozícia" className="px-2 py-3">{r.position}{r.position !== r.roleLabel && r.role !== 'broker' ? <span className="block text-muted">{ROLE_LABEL[r.role as keyof typeof ROLE_LABEL] ?? r.role}</span> : null}</td>
                  <td data-label="Úroveň" className="px-2 py-3">{r.level ? <span className="rounded-md bg-warning-bg px-1.5 text-base font-semibold text-warning" title={r.level.manual ? 'Percento určil admin' : r.level.name ? `Kariérna úroveň ${r.level.name}` : 'Pásmo podľa hrubej provízie za 12 mesiacov'}>{r.level.pct} %{r.level.manual ? ' (určené)' : ''}{r.level.name ? <span className="block">{r.level.name}</span> : null}</span> : '–'}</td>
                  <td data-label="Kontakt" className="px-2 py-3"><a href={`mailto:${r.email}`} className="block text-green-700 underline">{r.email}</a>{r.phone ? <span className="block">{r.phone}</span> : null}</td>
                  <td data-label="Stav" className="px-2 py-3"><span className={`inline-flex rounded-full px-2.5 py-0.5 text-base font-semibold ring-1 ring-inset ${STATUS_STYLE[r.status]}`}>{USER_STATUS_LABEL[r.status]}</span></td>
                  <td data-label="Akcie" className="whitespace-nowrap px-2 py-3">
                    <span className="flex">
                      <Link href={`/crm/tim/${r.id}/`} aria-label={`Detail: ${r.name}`} title="Detail" className={icon}><ScanSearch aria-hidden className="size-5" /></Link>
                      <Link href={`/crm/tim/${r.id}/#karta`} aria-label={`Upraviť: ${r.name}`} title="Upraviť" className={icon}><Pencil aria-hidden className="size-5" /></Link>
                      {r.status !== 'vypnuty' && !self && (
                        <form action={deactivateStaff}>
                          <input type="hidden" name="id" value={r.id} />
                          <ConfirmSubmit label={`Odstrániť: ${r.name}`} message={`Vypnúť účet ${r.name}? Neprihlási sa, história a provízie ostanú.`} className={icon}><Trash2 aria-hidden className="size-5" /></ConfirmSubmit>
                        </form>
                      )}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-subtle px-4 py-3 text-muted">
          <span>Záznamy {rows.length === 0 ? 0 : (page - 1) * f.n + 1} až {Math.min(page * f.n, rows.length)} z celkom {rows.length}</span>
          <span className="flex gap-2">
            {page > 1 && <Link href={usersHref(f, { p: page - 1 })} className="inline-flex min-h-11 items-center rounded-xl border border-control px-4 font-medium text-green-950">Predchádzajúca</Link>}
            {page < pages && <Link href={usersHref(f, { p: page + 1 })} className="inline-flex min-h-11 items-center rounded-xl border border-control px-4 font-medium text-green-950">Ďalšia</Link>}
          </span>
        </div>
      </div>

      <section id="pridat" className="mt-6 rounded-2xl border border-subtle bg-white p-5 shadow-card" aria-labelledby="pridat-h">
        <h2 id="pridat-h" className="text-xl font-semibold">Pridať používateľa</h2>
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
            <select id="inv-role" name="role" required defaultValue="broker" className={inputStyles}>
              <option value="broker">Maklér</option><option value="admin">Admin</option><option value="finance">Financie</option><option value="lawyer">Právnik</option>
            </select>
          </div>
          <div>
            <label htmlFor="inv-branch" className="mb-1.5 block text-base font-medium">Pobočka (maklér ju musí mať)</label>
            <select id="inv-branch" name="branch" defaultValue="" className={inputStyles}>
              <option value="">Bez pobočky (admin, financie, právnik)</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>
          <div className="sm:col-span-2">
            <Button type="submit">Poslať pozvánku</Button>
            <p className="mt-2 text-base text-muted">Kolega dostane e-mail s odkazom, cez ktorý si nastaví heslo. Odkaz platí obmedzený čas.</p>
          </div>
        </form>
      </section>
      {all.length === 0 && <Empty>Zatiaľ tu nie je žiadny používateľ.</Empty>}
    </>
  );
}
