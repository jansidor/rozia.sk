'use client';

import { useRef, useState, type DragEvent } from 'react';
import { AlertTriangle, CheckCircle2, FileUp, Loader2, RotateCcw } from 'lucide-react';
import { MandateFields } from '@/components/mandate-fields';
import { Button } from '@/components/ui/button';
import { GuardedForm } from '@/components/guarded-form';
import { MAX_LV_BYTES, htmlToText, mandateDraftFromLv, mergeLv, parseLvText, suggestPropertyType, sharesLabel, toStoredLv, toStoredOwners, unitKey, givenNameFirst, storedOwnerName, type LvData } from '@/lib/crm/lv';

type State =
  | { step: 'idle'; error?: string }
  | { step: 'reading'; name: string }
  | { step: 'done'; names: string[]; parts: LvData[]; lv: LvData };

const MAX_FILES = 6;

const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
const isHtml = (f: File) => f.type === 'text/html' || /\.html?$/i.test(f.name);

/**
 * Nábor z listu vlastníctva. Súbor sa číta len v prehliadači makléra: na server ani do úložiska sa súbor LV neposiela,
 * na server ide až formulár, ktorý maklér skontroloval (rovnaký ako pri ručnom nábore + LV, parcela, výmera, poznámka)
 * a údaje o nehnuteľnosti z LV bez vlastníkov (toStoredLv, mandate_lv z migrácie 0015).
 */
/** Pri LV celého bytového domu: „· byt č. 12, vchod 25“ pri vlastníkovi. */
const unitLabel = (lv: LvData, key: string | null | undefined) => {
  const u = key ? lv.units.find((x) => unitKey(x) === key) : null;
  return u ? ` · byt č. ${u.number}${u.entrance ? `, vchod ${u.entrance}` : ''}` : '';
};

export function LvIntake({ type, transaction }: { type?: string | undefined; transaction?: string | undefined }) {
  const [state, setState] = useState<State>({ step: 'idle' });
  const [owner, setOwner] = useState(0);
  const [ptype, setPtype] = useState<string | undefined>(type);
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  /** Prečíta jeden alebo viac súborov (LV môže byť rozdelený do viacerých) a zlúči ich s už načítanými. */
  async function read(list: FileList | File[] | null | undefined, prev?: { names: string[]; parts: LvData[] }) {
    const files = Array.from(list ?? []);
    if (!files.length) return;
    const names = [...(prev?.names ?? [])];
    const parts = [...(prev?.parts ?? [])];
    if (names.length + files.length > MAX_FILES) return setState(prev ? { step: 'done', names, parts, lv: mergeLv(parts, names) } : { step: 'idle', error: `Najviac ${MAX_FILES} súborov.` });
    const bad = files.find((f) => !isPdf(f) && !isHtml(f));
    if (bad) return setState({ step: 'idle', error: 'Nahrajte PDF alebo HTML výpis listu vlastníctva.' });
    if (files.some((f) => f.size > MAX_LV_BYTES)) return setState({ step: 'idle', error: 'Súbor je väčší ako 10 MB.' });
    setState({ step: 'reading', name: files.map((f) => f.name).join(', ') });
    try {
      for (const file of files) {
        const text = isPdf(file) ? await (await import('@/lib/crm/pdf-text')).pdfToText(await file.arrayBuffer()) : htmlToText(await file.text());
        parts.push(parseLvText(text));
        names.push(file.name);
      }
      const lv = mergeLv(parts, names);
      setOwner(0);
      setPtype((t) => t ?? suggestPropertyType(lv));
      setState({ step: 'done', names, parts, lv });
    } catch {
      setState({ step: 'idle', error: 'Súbor sa nepodarilo prečítať. Skúste iný výpis alebo prepnite na Ručne.' });
    }
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDrag(false);
    void read(e.dataTransfer.files);
  };

  if (state.step !== 'done') {
    return (
      <div className="space-y-3">
        <label
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={onDrop}
          className={
            'flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-4 py-5 text-center sm:gap-3 sm:px-6 sm:py-12 transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-green-700 ' +
            (drag ? 'border-green-700 bg-green-50' : 'border-control bg-white hover:border-green-700')
          }
        >
          {state.step === 'reading'
            ? <Loader2 aria-hidden className="size-10 animate-spin text-green-700" />
            : <span className="grid size-12 place-items-center rounded-2xl bg-green-50 text-green-700 sm:size-16"><FileUp aria-hidden className="size-6 sm:size-8" /></span>}
          <span className="text-xl font-semibold">{state.step === 'reading' ? `Čítam ${state.name}…` : 'Pretiahnite sem list vlastníctva (aj viac súborov)'}</span>
          <span className="max-w-lg text-muted">
            PDF alebo HTML výpis z katastra (ESKN, katasterportal.sk), najviac 10 MB. Ak je LV rozdelený do viacerých súborov, vyberte ich naraz, údaje sa spoja. Načítame katastrálne územie, parcely, stavby, vlastníkov a ťarchy na kontrolu.
          </span>
          <span className="inline-flex min-h-11 items-center rounded-xl border-2 border-green-950 bg-white px-5 font-semibold">Vybrať súbor</span>
          <input ref={input} type="file" accept="application/pdf,.pdf,text/html,.html,.htm" className="sr-only" onChange={(e) => void read(e.target.files)} multiple disabled={state.step === 'reading'} />
        </label>
        {state.step === 'idle' && state.error && <p role="alert" className="rounded-xl border border-danger bg-danger-bg px-4 py-3 font-medium text-danger">{state.error}</p>}
        <p className="text-muted">Súbor sa spracuje len vo vašom prehliadači a nikam sa neposiela. K náboru sa uložia len údaje o nehnuteľnosti (parcely, stavby, byty), nie vlastníci ani rodné čísla. Skenované LV (fotka, obrázok) zatiaľ nevieme prečítať, vtedy prepnite na Ručne.</p>
      </div>
    );
  }

  const { lv, names, parts } = state;
  const name = names.join(', ');
  const chosen = lv.owners[owner];
  const draft = mandateDraftFromLv(lv, ptype ?? null, owner);
  const found = [
    lv.lvNo && `LV č. ${lv.lvNo}`,
    lv.cadastralArea && `k. ú. ${lv.cadastralArea}`,
    lv.parcels.length && `${lv.parcels.length} parc.`,
    lv.buildings.length && `${lv.buildings.length} stavba`,
    lv.units.length && `${lv.units.length} byt/NP`,
    `${lv.owners.length} vlastník${lv.owners.length === 1 ? '' : 'ov'}`,
  ].filter(Boolean).join(' · ');

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-subtle bg-white p-4 shadow-card" aria-labelledby="lv-vysledok">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="lv-vysledok" className="flex items-center gap-2 text-lg font-semibold"><CheckCircle2 aria-hidden className="size-5 text-success" /> Načítané z {names.length > 1 ? `${names.length} súborov` : name}</h2>
            <p className="text-muted">{found}</p>
            {names.length > 1 && <p className="text-muted">{name}</p>}
          </div>
          <div className="flex flex-wrap gap-1">
            {names.length < MAX_FILES && (
              <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl px-3 font-medium text-green-700 hover:bg-green-50 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-green-700">
                <FileUp aria-hidden className="size-4" /> Pridať ďalší súbor LV
                <input type="file" multiple accept="application/pdf,.pdf,text/html,.html,.htm" className="sr-only" onChange={(e) => { void read(e.target.files, { names, parts }); e.target.value = ''; }} />
              </label>
            )}
            <button type="button" onClick={() => setState({ step: 'idle' })} className="inline-flex min-h-11 items-center gap-2 rounded-xl px-3 font-medium text-green-700 hover:bg-green-50"><RotateCcw aria-hidden className="size-4" /> Začať odznova</button>
          </div>
        </div>
        {lv.warnings.length > 0 && (
          <ul className="mt-3 space-y-1.5 rounded-xl bg-warning-bg p-3 text-warning">
            {lv.warnings.map((w) => <li key={w} className="flex gap-2"><AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />{w}</li>)}
          </ul>
        )}
        {lv.owners.length > 0 && (
          <fieldset className="mt-4">
            <legend className="mb-2 font-semibold">Kto je klient (zmluvná strana)?</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {lv.owners.map((o, i) => (
                <label key={`${o.order}-${o.name}`} className="flex cursor-pointer items-start gap-3 rounded-xl border-2 border-subtle p-3 has-[:checked]:border-green-950 has-[:checked]:bg-green-50">
                  <input type="radio" name="lv_owner" checked={owner === i} onChange={() => setOwner(i)} className="mt-1 size-5 shrink-0" />
                  <span>
                    <span className="block font-semibold">{o.name} <span className="font-normal text-muted">· podiel {sharesLabel(o, lv)}{unitLabel(lv, o.unit)}</span></span>
                    <span className="block text-muted">{[o.birthDate && `nar. ${o.birthDate}`, o.detail].filter(Boolean).join(' · ')}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        )}
        {lv.encumbrances.length > 0 && (
          <details className="mt-4">
            <summary className="min-h-11 cursor-pointer content-center font-semibold">Ťarchy (časť C): {lv.encumbrances.length}</summary>
            <ol className="ml-5 list-decimal space-y-1 text-muted">{lv.encumbrances.map((t) => <li key={t}>{t}</li>)}</ol>
          </details>
        )}
      </section>

      <GuardedForm action="/crm/nabory/novy/vytvorit/" pendingLabel="Vytváram nábor a pripravujem pracovný list. Počkajte, nekliknite znova." className="space-y-6" key={`${name}-${owner}`}>
        <input type="hidden" name="source" value="lv" />
        <input type="hidden" name="lv_data" value={JSON.stringify(toStoredLv(lv, owner, ptype))} />
        <MandateFields
          withLv
          onTypeChange={setPtype}
          d={{ type: ptype, transaction, fullName: chosen ? givenNameFirst(storedOwnerName(chosen)) : '', address: draft.address, lvNo: draft.lvNo, parcelNo: draft.parcelNo, areaM2: draft.areaM2, lvNote: draft.note }}
        />
        {lv.owners.length > 0 && (
          <fieldset className="rounded-xl border-2 border-subtle p-3">
            <input type="hidden" name="owners_data" value={JSON.stringify(toStoredOwners(lv, owner, ptype))} />
            <label className="flex cursor-pointer items-start gap-3">
              <input type="checkbox" name="owners_consent" value="1" className="mt-1 size-5 shrink-0" />
              <span>
                <span className="block font-semibold">Uložiť údaje vlastníkov na vyplnenie zmlúv</span>
                <span className="block text-muted">
                  Klient súhlasil, že meno, adresu trvalého pobytu, dátum narodenia a podiel {lv.owners.length > 1 ? `všetkých ${lv.owners.length} vlastníkov` : 'vlastníka'} z LV
                  uložíme k náboru a doplníme do zmlúv. Vidí ich len zodpovedný maklér a správca, zmažú sa pri anonymizácii náboru. Rodné číslo sa neukladá nikdy.
                </span>
              </span>
            </label>
          </fieldset>
        )}
        <p className="rounded-xl bg-info-bg p-3 text-info">Údaje z LV sú návrh. Pred vytvorením náboru ich porovnajte s výpisom.</p>
        <Button type="submit" size="lg">Vytvoriť nábor a otvoriť pracovný list</Button>
      </GuardedForm>
    </div>
  );
}
