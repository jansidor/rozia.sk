import type { Metadata } from 'next';
import { requireStaff } from '@/lib/crm/session';
import { Flash, PageTitle, dateTime } from '@/components/crm-ui';
import { Button } from '@/components/ui/button';
import { inputStyles } from '@/components/ui/field';
import { deleteCareerLevel, saveCareerLevel, setAssignmentMode, setBranchActive, setTipperActive } from '../../actions';

export const metadata: Metadata = { title: 'Nastavenia' };

const INFO: Record<string, string> = {
  archive_retention_months: 'Archív nedohodnutých náborov (mesiace, potom anonymizácia)',
  lead_retention_months: 'Ocenenie bez spolupráce (mesiace)',
  web_lead_retention_months: 'Dopyty z webu rozia.sk (mesiace)',
  audit_retention_months: 'Záznamy o prístupe a zmenách (mesiace)',
  return_match_threshold: 'Vrátený klient: zhoda nehnuteľnosti od',
};

export default async function Settings({ searchParams }: { searchParams: Promise<{ ok?: string; chyba?: string }> }) {
  const { ok, chyba } = await searchParams;
  const { supa } = await requireStaff('admin');
  const { data } = await supa.from('app_settings').select('key, value, updated_at');
  const { data: branchData } = await supa.from('branches').select('id, name, city, active').order('name');
  const branches = (branchData ?? []) as { id: string; name: string; city: string; active: boolean }[];
  const { data: tipperData } = await supa.from('tippers').select('id, kind, full_name, contact, active').order('full_name');
  const { data: usedData } = await supa.from('mandates').select('tipper_id').not('tipper_id', 'is', null);
  const usage = new Map<string, number>();
  for (const r of (usedData ?? []) as { tipper_id: string }[]) usage.set(r.tipper_id, (usage.get(r.tipper_id) ?? 0) + 1);
  const tippers = (tipperData ?? []) as { id: string; kind: string; full_name: string; contact: string | null; active: boolean }[];
  const { data: levelData } = await supa.from('career_levels').select('id, name, min_deals, coefficient').order('min_deals');
  const levels = (levelData ?? []) as { id: string; name: string; min_deals: number; coefficient: number | null }[];
  const rows = (data ?? []) as { key: string; value: unknown; updated_at: string }[];
  const get = (k: string) => rows.find((r) => r.key === k);
  const mode = String(get('assignment_mode')?.value ?? 'manual');
  const show = (k: string, v: unknown) => (k === 'return_match_threshold' ? `${Math.round(Number(v) * 100)} %` : String(v));

  return (
    <>
      <PageTitle lead="Zmena platí hneď pre nové ocenenia. Už pridelené ocenenia sa nemenia.">Nastavenia</PageTitle>
      <Flash ok={ok} error={chyba} />

      <section className="rounded-2xl border border-subtle bg-white p-5 shadow-card" aria-labelledby="pridelenie">
        <h2 id="pridelenie" className="text-xl font-semibold">Pridelenie nových ocenení</h2>
        <form action={setAssignmentMode} className="mt-4 space-y-4">
          <fieldset className="space-y-3">
            <legend className="sr-only">Spôsob pridelenia</legend>
            <label className="flex items-start gap-3">
              <input type="radio" name="mode" value="manual" defaultChecked={mode !== 'round_robin'} className="mt-1 size-5 shrink-0" />
              <span><strong>Fáza 1: ručne admini.</strong> Všetky nové ocenenia čakajú v zozname Na pridelenie s navrhnutou pobočkou.</span>
            </label>
            <label className="flex items-start gap-3">
              <input type="radio" name="mode" value="round_robin" defaultChecked={mode === 'round_robin'} className="mt-1 size-5 shrink-0" />
              <span>
                <strong>Fáza 2: striedavo v pobočke.</strong> Ocenenie dostane dostupný maklér pobočky, ktorý najdlhšie nič nedostal.
                Ak nie je nikto dostupný, ide do záložnej pobočky, inak ostane v Nepridelených.
              </span>
            </label>
          </fieldset>
          <Button type="submit">Uložiť</Button>
        </form>
        <p className="mt-3 text-base text-muted">Naposledy zmenené: {dateTime(get('assignment_mode')?.updated_at)}. Každá zmena sa zapíše do auditu.</p>
      </section>

      <section className="mt-6 rounded-2xl border border-subtle bg-white p-5 shadow-card" aria-labelledby="pobocky">
        <h2 id="pobocky" className="text-xl font-semibold">Pobočky</h2>
        <p className="mt-1 text-muted">Vypnutá pobočka sa neponúka pri novom používateľovi. Vypnúť ju nejde, kým v nej pracujú aktívni ľudia.</p>
        <ul className="mt-3 divide-y divide-subtle">
          {branches.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
              <span><strong>{b.name}</strong>{b.city && b.city !== b.name ? <span className="text-muted"> · {b.city}</span> : null}</span>
              <form action={setBranchActive} className="flex items-center gap-3">
                <input type="hidden" name="id" value={b.id} />
                <input type="hidden" name="active" value={b.active ? '0' : '1'} />
                <span className={b.active ? 'text-success' : 'text-muted'}>{b.active ? 'Aktívna' : 'Vypnutá'}</span>
                <Button type="submit" variant="secondary">{b.active ? 'Vypnúť' : 'Zapnúť'}</Button>
              </form>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-6 rounded-2xl border border-subtle bg-white p-5 shadow-card" aria-labelledby="kariera">
        <h2 id="kariera" className="text-xl font-semibold">Kariérne úrovne</h2>
        <p className="mt-1 text-muted">Úroveň makléra je najvyššia, ktorej hranica počtu uzavretých obchodov je splnená. Počítajú sa obchody v Rozii a obchody z minulosti zadané v karte používateľa. Koeficient úrovne (napr. 0.45 = 45 %, najviac 0.70) je podiel makléra z provízie pri novom zaúčtovaní obchodu. Už zaúčtované provízie sa nemenia.</p>
        {levels.length === 0 ? <p className="mt-3 text-muted">Zatiaľ nie sú nastavené žiadne úrovne.</p> : (
          <ul className="mt-3 divide-y divide-subtle">
            {levels.map((l) => (
              <li key={l.id} className="flex flex-wrap items-end justify-between gap-3 py-2">
                <form action={saveCareerLevel} className="flex flex-wrap items-end gap-3">
                  <input type="hidden" name="id" value={l.id} />
                  <div><label htmlFor={`ln-${l.id}`} className="mb-1.5 block text-base font-medium">Názov</label><input id={`ln-${l.id}`} name="name" defaultValue={l.name} maxLength={60} required className={`${inputStyles} w-48`} /></div>
                  <div><label htmlFor={`lm-${l.id}`} className="mb-1.5 block text-base font-medium">Od počtu obchodov</label><input id={`lm-${l.id}`} name="min" inputMode="numeric" defaultValue={l.min_deals} required className={`${inputStyles} w-32`} /></div>
                  <div><label htmlFor={`lc-${l.id}`} className="mb-1.5 block text-base font-medium">Koeficient (podiel z provízie)</label><input id={`lc-${l.id}`} name="coef" inputMode="decimal" defaultValue={l.coefficient ?? ''} className={`${inputStyles} w-32`} /></div>
                  <Button type="submit" variant="secondary">Uložiť</Button>
                </form>
                <form action={deleteCareerLevel}><input type="hidden" name="id" value={l.id} /><Button type="submit" variant="secondary">Zmazať</Button></form>
              </li>
            ))}
          </ul>
        )}
        <form action={saveCareerLevel} className="mt-4 flex flex-wrap items-end gap-3 border-t border-subtle pt-4">
          <div><label htmlFor="new-level-name" className="mb-1.5 block text-base font-medium">Nová úroveň</label><input id="new-level-name" name="name" maxLength={60} required className={`${inputStyles} w-48`} /></div>
          <div><label htmlFor="new-level-min" className="mb-1.5 block text-base font-medium">Od počtu obchodov</label><input id="new-level-min" name="min" inputMode="numeric" required className={`${inputStyles} w-32`} /></div>
          <div><label htmlFor="new-level-coef" className="mb-1.5 block text-base font-medium">Koeficient (nepovinný)</label><input id="new-level-coef" name="coef" inputMode="decimal" className={`${inputStyles} w-32`} /></div>
          <Button type="submit">Pridať úroveň</Button>
        </form>
      </section>

      <section className="mt-6 rounded-2xl border border-subtle bg-white p-5 shadow-card" aria-labelledby="tiperi">
        <h2 id="tiperi" className="text-xl font-semibold">Tipéri</h2>
        <p className="mt-1 text-muted">Tipéra pridáva maklér pri obchodnom prípade (externý človek alebo kolega). Vypnutý sa neponúka pri novom prípade, na starých ostáva.</p>
        {tippers.length === 0 ? <p className="mt-3 text-muted">Zatiaľ žiadni tipéri.</p> : (
          <ul className="mt-3 divide-y divide-subtle">
            {tippers.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                <span><strong>{t.full_name}</strong><span className="text-muted"> · {t.kind === 'kolega' ? 'kolega' : 'externý'}{t.contact ? ` · ${t.contact}` : ''} · prípadov: {usage.get(t.id) ?? 0}</span></span>
                <form action={setTipperActive} className="flex items-center gap-3">
                  <input type="hidden" name="id" value={t.id} />
                  <input type="hidden" name="active" value={t.active ? '0' : '1'} />
                  <span className={t.active ? 'text-success' : 'text-muted'}>{t.active ? 'Aktívny' : 'Vypnutý'}</span>
                  <Button type="submit" variant="secondary">{t.active ? 'Vypnúť' : 'Zapnúť'}</Button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-6 rounded-2xl border border-subtle bg-white p-5 shadow-card" aria-labelledby="uchovavanie">
        <h2 id="uchovavanie" className="text-xl font-semibold">Uchovávanie údajov</h2>
        <p className="mt-1 text-muted">Hodnoty zodpovedajú zverejneným zásadám ochrany osobných údajov, preto sa tu nemenia.</p>
        <dl className="mt-3 divide-y divide-subtle">
          {Object.entries(INFO).map(([k, label]) => (
            <div key={k} className="flex justify-between gap-4 py-2">
              <dt>{label}</dt>
              <dd className="tabular font-medium">{get(k) ? show(k, get(k)?.value) : '–'}</dd>
            </div>
          ))}
        </dl>
      </section>
    </>
  );
}
