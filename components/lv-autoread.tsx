'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { MAX_LV_BYTES, htmlToText, mergeLv, parseLvText, toStoredLv, toStoredOwners, type LvData } from '@/lib/crm/lv';

const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

/**
 * Vložený do formulára Dokumentácie: keď maklér vyberie druh „List vlastníctva“ a PDF, súbor sa prečíta v prehliadači
 * a údaje z LV idú s formulárom na server (nehnuteľnosť vždy, vlastníci len so súhlasom klienta). Rodné číslo sa neposiela.
 */
export function LvAutoRead({ formId }: { formId: string }) {
  const [lv, setLv] = useState<LvData | null>(null);
  const [owner, setOwner] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const form = document.getElementById(formId) as HTMLFormElement | null;
    if (!form) return;
    const run = async () => {
      const kind = (form.elements.namedItem('kind') as HTMLSelectElement | null)?.value;
      const file = (form.elements.namedItem('file') as HTMLInputElement | null)?.files?.[0];
      setLv(null); setError('');
      if (kind !== 'lv' || !file) return;
      if (!isPdf(file)) return setError('LV z tohto súboru nevieme prečítať, nahrá sa len ako súbor. Údaje načítajte v kroku 1 Obchodu.');
      if (file.size > MAX_LV_BYTES) return;
      setBusy(true);
      try {
        const merged = mergeLv([parseLvText(await (await import('@/lib/crm/pdf-text')).pdfToText(await file.arrayBuffer()))], [file.name]);
        if (!merged.lvNo && !merged.parcels.length && !merged.units.length) setError('Na LV sme nenašli údaje o nehnuteľnosti, nahrá sa len ako súbor.');
        else { setOwner(0); setLv(merged); }
      } catch {
        setError('LV sa nepodarilo prečítať, nahrá sa len ako súbor.');
      }
      setBusy(false);
    };
    // Len zmena druhu dokumentu alebo súboru; zaškrtnutie súhlasu (tiež „change“ vo formulári) nesmie LV načítať znova.
    const onChange = (e: Event) => {
      const name = (e.target as HTMLInputElement | null)?.name;
      if (name === 'kind' || name === 'file') void run();
    };
    form.addEventListener('change', onChange);
    return () => form.removeEventListener('change', onChange);
  }, [formId]);

  if (!busy && !lv && !error) return null;
  return (
    <div className="space-y-3 rounded-xl bg-surface p-3 sm:col-span-2" key={owner}>
      {busy && <p className="flex items-center gap-2"><Loader2 aria-hidden className="size-4 animate-spin" /> Čítam LV…</p>}
      {error && <p role="alert" className="text-warning">{error}</p>}
      {lv && (
        <>
          <input type="hidden" name="lv_data" value={JSON.stringify(toStoredLv(lv, owner))} />
          <input type="hidden" name="owners_data" value={JSON.stringify(toStoredOwners(lv, owner))} />
          <p className="flex items-start gap-2 font-semibold"><CheckCircle2 aria-hidden className="mt-0.5 size-5 shrink-0 text-success" /> LV prečítané ({[lv.lvNo && `č. ${lv.lvNo}`, lv.cadastralArea && `k. ú. ${lv.cadastralArea}`, `${lv.owners.length} vlastník${lv.owners.length === 1 ? '' : 'ov'}`].filter(Boolean).join(', ')}). Údaje sa po nahratí doplnia do zmlúv.</p>
          {lv.owners.length > 1 && (
            <fieldset>
              <legend className="mb-1 font-medium">Kto je klient (zmluvná strana)?</legend>
              {lv.owners.map((o, i) => (
                <label key={`${o.order}-${o.name}`} className="flex cursor-pointer items-center gap-3 py-1">
                  <input type="radio" name="lv_owner" checked={owner === i} onChange={() => setOwner(i)} className="size-5" />
                  <span>{o.name} <span className="text-muted">· podiel {o.share}</span></span>
                </label>
              ))}
            </fieldset>
          )}
          <label className="flex cursor-pointer items-start gap-3">
            <input type="checkbox" name="owners_consent" value="1" className="mt-1 size-5 shrink-0" />
            <span><span className="block font-semibold">Klient súhlasil s uložením údajov vlastníkov</span>
              <span className="block text-muted">Bez súhlasu sa uložia len údaje o nehnuteľnosti. So súhlasom aj meno, adresa, dátum narodenia a podiel vlastníkov (rodné číslo nikdy).</span></span>
          </label>
        </>
      )}
    </div>
  );
}
