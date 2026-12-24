import type { Metadata } from 'next';
import { requireStaff } from '@/lib/crm/session';
import { Empty, Flash, PageTitle } from '@/components/crm-ui';
import { Button } from '@/components/ui/button';
import { inputStyles } from '@/components/ui/field';
import { setDriveFolder } from '../../actions';

export const metadata: Metadata = { title: 'Google Disk' };

const OPEN = 'inline-flex min-h-11 items-center rounded-xl bg-green-950 px-5 font-semibold text-white hover:bg-green-900';

export default async function Drive({ searchParams }: { searchParams: Promise<{ ok?: string; chyba?: string }> }) {
  const { ok, chyba } = await searchParams;
  const { supa, me } = await requireStaff('broker', 'admin');
  const isAdmin = me.role === 'admin';
  const { data, error } = await supa.from('staff').select('id, full_name, role, drive_folder_url').eq('active', true).order('full_name');
  const rows = (data ?? []) as { id: string; full_name: string; role: string; drive_folder_url: string | null }[];
  const mine = rows.find((r) => r.id === me.id)?.drive_folder_url ?? null;
  // Admini, ktorí zároveň makléria (Radovan, Ján Sidor, Ján Černák), majú priečinok ako makléri.
  const brokers = rows.filter((r) => r.role === 'broker' || r.role === 'admin');

  return (
    <>
      <PageTitle lead="Váš priečinok vo firemnom Google Disku NajBývania. Nahrávajte sem fotky a videá z nehnuteľností alebo na propagáciu. Firma vám tu necháva podklady a hotové videá a fotografie.">Google Disk</PageTitle>
      <Flash ok={ok} error={chyba ?? (error ? 'Priečinok sa nepodarilo načítať.' : undefined)} />

      <section className="mb-6 rounded-2xl border border-subtle bg-white p-5 shadow-card">
        <h2 className="text-lg font-semibold">Môj priečinok</h2>
        {mine ? (
          <>
            <p className="mt-1 text-muted">Otvorí sa v Google Disku. Prihláste sa účtom, ktorý vám NajBývanie zdieľalo.</p>
            <a href={mine} target="_blank" rel="noopener noreferrer" className={`${OPEN} mt-4`}>Otvoriť môj priečinok</a>
          </>
        ) : (
          <p className="mt-1 text-muted">Priečinok vám ešte nebol vytvorený. Požiadajte administrátora, aby vám ho založil a uložil odkaz.</p>
        )}
      </section>

      {isAdmin && (
        <section>
          <h2 className="mb-1 text-lg font-semibold">Priečinky maklérov a adminov</h2>
          <p className="mb-3 text-muted">Priečinok založte na firemnom Disku, zdieľajte ho len s daným maklérom a vložte sem jeho odkaz. Maklér vidí iba svoj odkaz.</p>
          {brokers.length === 0 ? (
            <Empty>Zatiaľ nie je žiadny aktívny maklér ani admin.</Empty>
          ) : (
            <ul className="space-y-3">
              {brokers.map((b) => (
                <li key={b.id} className="rounded-2xl border border-subtle bg-white p-4 shadow-card">
                  <p className="text-lg font-semibold">{b.full_name}{b.role === 'admin' ? <span className="ml-2 text-base font-medium text-muted">admin</span> : null}</p>
                  <form action={setDriveFolder} className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-end">
                    <input type="hidden" name="id" value={b.id} />
                    <div className="flex-1">
                      <label htmlFor={`drive-${b.id}`} className="mb-1.5 block text-base font-medium">Odkaz na priečinok</label>
                      <input id={`drive-${b.id}`} name="url" type="url" inputMode="url" defaultValue={b.drive_folder_url ?? ''} placeholder="https://drive.google.com/drive/folders/…" maxLength={200} className={inputStyles} />
                    </div>
                    <Button type="submit" variant="secondary">Uložiť</Button>
                    {b.drive_folder_url && <a href={b.drive_folder_url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-green-700 underline">Otvoriť</a>}
                  </form>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </>
  );
}
