'use client';

import { startTransition, useActionState, useEffect, useState } from 'react';
import { saveNehnutelnosti, type NehFormState } from '@/app/crm/listing-actions';
import { Flash } from '@/components/crm-ui';
import { Button } from '@/components/ui/button';
import { inputStyles } from '@/components/ui/field';
import {
  BUILDING_TYPES, ELECTRIC, EQUIP, ESTATE, EXTRA_STATES, GAS, GROUND_TYPES, HEATING, HOUSE_TYPES, OWNERSHIP, POSITIONS, SEWAGE, TERRITORY, WATER,
  categoriesFor, needsFor, type Code, type NehData,
} from '@/lib/crm/nehnutelnosti';

interface Named { id: number; name: string }
export interface PickedTown extends Named { district: string }
interface Props { id: string; propertyType: string | null; data: NehData; town: PickedTown | null; parts: Named[]; streets: Named[]; hasEnergyClass: boolean; internalStreet: string | null }

const title = 'text-lg font-semibold';
const grid = 'mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3';

export function NehForm({ id, propertyType, data, town: savedTown, parts: savedParts, streets: savedStreets, hasEnergyClass, internalStreet }: Props) {
  const [state, action, pending] = useActionState<NehFormState, FormData>(saveNehnutelnosti, { error: null, ok: null });
  const [category, setCategory] = useState(data.category ?? 0);
  const [town, setTown] = useState<PickedTown | null>(savedTown);
  const [lists, setLists] = useState({ parts: savedParts, streets: savedStreets });
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<PickedTown[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) { setFound(null); return; }
    const stop = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/crm/inzeraty/lokality/?${new URLSearchParams({ q })}`, { signal: stop.signal });
        if (!res.ok) throw new Error();
        setFound(((await res.json()) as { towns: PickedTown[] }).towns); setFailed(false);
      } catch { if (!stop.signal.aborted) setFailed(true); }
    }, 250);
    return () => { clearTimeout(timer); stop.abort(); };
  }, [query]);

  async function pick(t: PickedTown) {
    try {
      const res = await fetch(`/crm/inzeraty/lokality/?obec=${t.id}`);
      if (!res.ok) throw new Error();
      setLists((await res.json()) as { parts: Named[]; streets: Named[] });
      setTown(t); setQuery(''); setFound(null); setFailed(false);
    } catch { setFailed(true); }
  }

  const needs = new Set(category ? needsFor(category) : []);
  const land = needs.has('land');
  const building = category > 0 && !land;
  const label = (name: string, text: string, required?: boolean) => <label htmlFor={name} className="mb-1.5 block text-base font-medium">{text}{required ? ' *' : ''}</label>;
  const select = (name: keyof NehData, text: string, options: Code[], required = false, empty = 'Vyberte') => (
    <div>{label(name, text, required)}
      <select id={name} name={name} defaultValue={String((Array.isArray(data[name]) ? (data[name] as number[])[0] : data[name]) ?? '')} className={inputStyles}>
        <option value="">{empty}</option>
        {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
      </select></div>
  );
  const input = (name: keyof NehData, text: string, required = false, mode: 'numeric' | 'decimal' | 'text' = 'numeric', max = 12) => (
    <div>{label(name, text, required)}<input id={name} name={name} inputMode={mode} maxLength={max} defaultValue={data[name] == null ? '' : String(data[name]).replace('.', mode === 'text' ? '.' : ',')} className={inputStyles} /></div>
  );
  const checks = (name: keyof NehData, text: string, options: Code[], required = false) => (
    <fieldset className="col-span-full"><legend className="text-base font-medium">{text}{required ? ' *' : ''}</legend>
      <div className="flex flex-wrap gap-x-5">
        {options.map((o) => (
          <label key={o.id} className="flex min-h-11 items-center gap-2"><input type="checkbox" name={name} value={o.id} defaultChecked={(data[name] as number[] | undefined)?.includes(o.id)} className="size-5 shrink-0" /> {o.label}</label>
        ))}
      </div></fieldset>
  );
  const tick = (name: 'no_energy_cert' | 'show_street', text: string) => (
    <label className="flex min-h-11 items-center gap-2 self-end py-2.5"><input type="checkbox" name={name} value="1" defaultChecked={data[name]} className="size-5 shrink-0" /> {text}</label>
  );

  return (
    // Odoslanie cez skript, aby po chybe ostalo vyplnené všetko (React by inak formulár vyprázdnil).
    <form onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); startTransition(() => action(fd)); }} className="space-y-6">
      <input type="hidden" name="id" value={id} />
      <p className="text-muted">Polia s hviezdičkou portál vyžaduje. Uložiť môžete aj nedokončené.</p>

      <section aria-labelledby="druh"><h2 id="druh" className={title}>Druh a vlastníctvo</h2>
        <div className={grid}>
          <div>{label('category', 'Druh nehnuteľnosti', true)}
            <select id="category" name="category" value={category || ''} onChange={(e) => setCategory(Number(e.target.value))} className={inputStyles}>
              <option value="">Vyberte</option>
              {categoriesFor(propertyType).map((g) => <optgroup key={g.label} label={g.label}>{g.items.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</optgroup>)}
            </select></div>
          {select('ownership', 'Vlastníctvo', OWNERSHIP, true)}
          {category >= 20 && category <= 24 && select('house_type', 'Typ domu', HOUSE_TYPES, false, 'Neuvedený')}
          {land && select('territory', 'Územie', TERRITORY, false, 'Neuvedené')}
        </div>
      </section>

      <section aria-labelledby="lokalita"><h2 id="lokalita" className={title}>Lokalita</h2>
        <input type="hidden" name="town_id" value={town?.id ?? ''} />
        <div className={grid}>
          <div>
            {label('town_q', 'Obec', true)}
            {town && <p className="mb-2 font-semibold">{town.name} <span className="font-normal text-muted">(okres {town.district})</span></p>}
            <input id="town_q" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (found?.[0]) void pick(found[0]); } }}
              placeholder={town ? 'Zmeniť obec…' : 'Začnite písať názov…'} autoComplete="off" className={inputStyles} />
            <div aria-live="polite">
              {failed && <p className="mt-2 text-danger">Obce sa nepodarilo načítať. Skúste to znova.</p>}
              {found && found.length === 0 && <p className="mt-2 text-muted">Takú obec portál nepozná.</p>}
              {found && found.length > 0 && (
                <ul className="mt-2 max-h-72 overflow-y-auto rounded-xl border border-subtle bg-white">
                  {found.map((t) => <li key={t.id}><button type="button" onClick={() => void pick(t)} className="min-h-11 w-full px-3.5 py-2 text-left hover:bg-green-50">{t.name} <span className="text-muted">(okres {t.district})</span></button></li>)}
                </ul>
              )}
            </div>
          </div>
          {town && lists.parts.length > 0 && (
            <div key={`p${town.id}`}>{label('part_id', 'Mestská časť')}
              <select id="part_id" name="part_id" defaultValue={town.id === data.town_id ? (data.part_id ?? '') : ''} className={inputStyles}>
                <option value="">Neuvedená</option>{lists.parts.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select></div>
          )}
          {town && lists.streets.length > 0 && (
            <div key={`s${town.id}`}>{label('street_id', 'Ulica', true)}
              <select id="street_id" name="street_id" defaultValue={town.id === data.town_id ? (data.street_id ?? '') : ''} className={inputStyles}>
                <option value="">Vyberte</option><option value="0">Nie je v zozname</option>{lists.streets.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
              <p className="mt-1.5 text-base text-muted">{internalStreet ? `V inzeráte: ${internalStreet}. ` : ''}Portál ulicu dostane, návštevníkom ju ukáže, len keď to povolíte.</p></div>
          )}
          {town && lists.streets.length > 0 && tick('show_street', 'Ukázať ulicu na portáli')}
        </div>
      </section>

      {building && (
        <section aria-labelledby="budova"><h2 id="budova" className={title}>Budova</h2>
          <div className={grid}>
            {input('year_built', 'Rok výstavby', needs.has('year'))}
            {input('year_renovated', 'Rok rekonštrukcie')}
            {select('state', 'Stav', EXTRA_STATES, false, 'Podľa údajov inzerátu')}
            {needs.has('position') && select('position', 'Poloha v budove', POSITIONS, true)}
            {input('floors', 'Počet nadzemných podlaží', needs.has('floors'))}
            {input('sublevels', 'Počet podzemných podlaží')}
            {input('building_area', 'Zastavaná plocha (m²)', needs.has('building_area'), 'decimal')}
            {select('equip_type', 'Zariadenie', EQUIP, false, 'Neuvedené')}
            {!hasEnergyClass && tick('no_energy_cert', 'Energetický certifikát nie je')}
            {checks('building_type', 'Typ stavby', BUILDING_TYPES, true)}
            {checks('heating', 'Kúrenie', HEATING)}
            {checks('estate', 'Vybavenie', ESTATE)}
          </div>
        </section>
      )}

      {(needs.has('ground') || needs.has('media')) && (
        <section aria-labelledby="siete"><h2 id="siete" className={title}>Pozemok a siete</h2>
          <div className={grid}>
            {needs.has('ground') && select('ground_type', 'Terén pozemku', GROUND_TYPES, true)}
            {needs.has('media') && <>{select('electric', 'Elektrina', ELECTRIC, true)}{select('gas', 'Plyn', GAS, true)}{checks('water', 'Voda', WATER, true)}{checks('sewage', 'Kanalizácia', SEWAGE, true)}</>}
          </div>
        </section>
      )}

      <section aria-labelledby="cena"><h2 id="cena" className={title}>Cena</h2>
        <div className={grid}>{input('price_note', 'Poznámka k cene', false, 'text', 200)}</div>
      </section>

      <div aria-live="polite"><Flash error={state.error ?? undefined} ok={state.ok ?? undefined} /></div>
      <Button type="submit" disabled={pending}>{pending ? 'Ukladám…' : 'Uložiť údaje pre portál'}</Button>
    </form>
  );
}
