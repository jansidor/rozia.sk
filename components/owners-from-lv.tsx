'use client';

import { useState } from 'react';
import { Loader2, Users } from 'lucide-react';
import { GuardedForm } from '@/components/guarded-form';
import { Button } from '@/components/ui/button';
import { MAX_LV_BYTES, htmlToText, mergeLv, parseLvText, toStoredLv, toStoredOwners, type LvData } from '@/lib/crm/lv';

const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
const isHtml = (f: File) => f.type === 'text/html' || /\.html?$/i.test(f.name);

/**
 * Doplnenie vlastníkov z LV k existujúcemu náboru (zmluva potrebuje adresu, dátum narodenia a spoluvlastníkov).
 * Súbor sa číta len v prehliadači; na server ide len meno, adresa, dátum narodenia a podiel (nikdy rodné číslo) a len so súhlasom klienta.
 */
export function OwnersFromLv({ id, collapsed = false }: { id: string; collapsed?: boolean }) {
  const [lv, setLv] = useState<LvData | null>(null);
  const [owner, setOwner] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function read(list: FileList | null) {
    const files = Array.from(list ?? []).slice(0, 6);
    if (!files.length) return;
    if (files.some((f) => !isPdf(f) && !isHtml(f))) return setError('Nahrajte PDF alebo HTML výpis listu vlastníctva.');
    if (files.some((f) => f.size > MAX_LV_BYTES)) return setError('Súbor je väčší ako 10 MB.');
    setError(''); setBusy(true);
    try {
      const parts: LvData[] = [];
      for (const f of files) parts.push(parseLvText(isPdf(f) ? await (await import('@/lib/crm/pdf-text')).pdfToText(await f.arrayBuffer()) : htmlToText(await f.text())));
      const merged = mergeLv(parts, files.map((f) => f.name));
      if (!merged.lvNo && !merged.parcels.length && !merged.units.length) setError('Na LV sme nenašli údaje o nehnuteľnosti. Skúste iný výpis.');
      else { setOwner(0); setLv(merged); }
    } catch {
      setError('Súbor sa nepodarilo prečítať.');
    }
    setBusy(false);
  }

  return (
    <details open={!collapsed} className="mt-5 rounded-2xl bg-white p-4 ring-1 ring-subtle">
      <summary className="flex min-h-11 cursor-pointer items-center gap-2 font-semibold">
        <Users aria-hidden className="size-5 text-green-700" /> Načítať údaje z LV do zmlúv (okres, obec, LV, parcela, byt, vlastníci)
      </summary>
      <div className="mt-3 space-y-3">
        <p className="text-muted">LV nahraté v Dokumentácii sa do zmlúv nečíta, je len uložené. Údaje do zmlúv sa berú až odtiaľto: nahrajte LV sem, súbor sa číta len vo vašom prehliadači.</p>
        <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border-2 border-green-950 bg-white px-5 font-semibold">
          {busy ? <Loader2 aria-hidden className="size-5 animate-spin" /> : null} Vybrať LV (PDF alebo HTML)
          <input type="file" multiple accept="application/pdf,.pdf,text/html,.html,.htm" className="sr-only" disabled={busy} onChange={(e) => void read(e.target.files)} />
        </label>
        {error && <p role="alert" className="rounded-xl border border-danger bg-danger-bg px-4 py-3 font-medium text-danger">{error}</p>}
        {lv && (
          <GuardedForm action={`/crm/nabory/${id}/vlastnici/`} pendingLabel="Ukladám údaje z LV. Počkajte." className="space-y-3" key={owner}>
            <input type="hidden" name="owners_data" value={JSON.stringify(toStoredOwners(lv, owner))} />
            <input type="hidden" name="lv_data" value={JSON.stringify(toStoredLv(lv, owner))} />
            <fieldset>
              <legend className="mb-2 font-semibold">Kto je klient (zmluvná strana)?</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {lv.owners.map((o, i) => (
                  <label key={`${o.order}-${o.name}`} className="flex cursor-pointer items-start gap-3 rounded-xl border-2 border-subtle p-3 has-[:checked]:border-green-950 has-[:checked]:bg-green-50">
                    <input type="radio" name="lv_owner" checked={owner === i} onChange={() => setOwner(i)} className="mt-1 size-5 shrink-0" />
                    <span><span className="block font-semibold">{o.name} <span className="font-normal text-muted">· podiel {o.share}</span></span>
                      <span className="block text-muted">{[o.birthDate && `nar. ${o.birthDate}`, o.detail].filter(Boolean).join(' · ')}</span></span>
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="flex cursor-pointer items-start gap-3">
              <input type="checkbox" name="owners_consent" value="1" className="mt-1 size-5 shrink-0" />
              <span>
                <span className="block font-semibold">Klient súhlasil s uložením údajov vlastníkov (nepovinné)</span>
                <span className="block text-muted">Bez súhlasu sa uložia len údaje o nehnuteľnosti. So súhlasom aj meno, adresa, dátum narodenia a podiel; uložia sa k náboru len na vyplnenie zmlúv, zmažú sa pri anonymizácii. Rodné číslo sa neukladá nikdy.</span>
              </span>
            </label>
            <Button type="submit">Uložiť údaje z LV</Button>
          </GuardedForm>
        )}
      </div>
    </details>
  );
}
