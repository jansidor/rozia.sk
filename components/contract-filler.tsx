'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import { AlertTriangle, FileDown } from 'lucide-react';
import { inputStyles } from '@/components/ui/field';
import { VoiceCapture } from '@/components/voice-capture';
import { SOURCE_LABEL, applyClientToParty, applyIdToParty, carryInto, isCarryKey, same, skDate, type Cand, type DocKey, type FieldDef, type Source } from '@/lib/crm/doc-fields';
import { useCarry } from '@/components/contract-carry';
import { shrinkPhoto } from '@/components/id-photo-fill';

/**
 * Jeden formulár pred stiahnutím zmluvy: každá hodnota je viditeľne označená zdrojom (LV, pracovný list, nábor, obchod, nahrávka, ručne).
 * Ak sa dva zdroje líšia, pole ostane prázdne a maklér vyberie. Čo chýba, ostane vo Worde bodkované. Rodné čísla sa zadávajú len sem,
 * idú len do Wordu a nikam sa neukladajú. Odoslanie je POST (hodnoty nejdú v adrese).
 */
const VOICE_EXAMPLE: Partial<Record<string, string>> = {
  zmluva: 'cenu, províziu, miesto podpisu a platnosť zmluvy',
  rezervacia: 'kupujúceho, cenu, zálohu, lehotu, notára a ťarchy',
  protokol: 'kupujúceho, stavy meračov, počet kľúčov a poznámky o stave nehnuteľnosti',
};
function dateChips(o: NonNullable<FieldDef['suggestDate']>, base: string): { label: string; value: string }[] {
  const b = /^\d{4}-\d{2}-\d{2}$/.test(base) ? new Date(`${base}T12:00:00Z`) : new Date();
  const iso = (x: Date) => x.toISOString().slice(0, 10);
  const out: { label: string; value: string }[] = [];
  for (const n of o.days ?? []) { const x = new Date(b); x.setUTCDate(x.getUTCDate() + n); out.push({ label: n === 0 ? 'Dnes' : `o ${n} dní`, value: iso(x) }); }
  for (const n of o.months ?? []) { const x = new Date(b); x.setUTCMonth(x.getUTCMonth() + n); if (o.from) x.setUTCDate(x.getUTCDate() - 1); out.push({ label: n % 12 === 0 ? `${n / 12} ${n === 12 ? 'rok' : n < 60 ? 'roky' : 'rokov'}` : `${n} mes.`, value: iso(x) }); }
  if (o.clear) out.push({ label: o.clear, value: '' });
  return out;
}
const udaje = (n: number) => (n === 1 ? 'údaj' : n >= 2 && n <= 4 ? 'údaje' : 'údajov');
const PROP_GROUP = 'Nehnuteľnosť (opis';
/** Strana, ktorú môže maklér vybrať z klientov: predpona polí a slovo do nadpisu. */
const PARTY: Partial<Record<string, { prefix: string; label: string }>> = {
  kupna: { prefix: 'buyer', label: 'kupujúceho' }, rezervacia: { prefix: 'buyer', label: 'kupujúceho' }, protokol: { prefix: 'buyer', label: 'kupujúceho' },
  najom: { prefix: 'tenant', label: 'nájomcu' }, obhliadka: { prefix: 'visitor', label: 'záujemcu' },
};
interface ClientHit { id: string; name: string; phone: string; email: string; address: string; birth: string; company: boolean; ico?: string }
export interface FillerRow { def: FieldDef; cands: Cand[] }

const submit = 'inline-flex min-h-11 items-center gap-2 rounded-xl bg-green-950 px-5 font-semibold text-white hover:bg-green-900 disabled:cursor-not-allowed disabled:opacity-50';
const badge = 'inline-flex items-center rounded-full px-2.5 py-0.5 text-base font-semibold ring-1 ring-inset';

const initial = (rows: FillerRow[]) => {
  const val: Record<string, string> = {}; const src: Record<string, Source | null> = {}; const cands: Record<string, Cand[]> = {};
  for (const r of rows) {
    cands[r.def.key] = r.cands;
    val[r.def.key] = r.cands.length === 1 ? r.cands[0]!.value : '';
    src[r.def.key] = r.cands.length === 1 ? r.cands[0]!.source : null;
  }
  return { val, src, cands };
};

export function ContractFiller({ id, doc, rows, sellers, today, voiceTitle, auto }: { id: string; doc: DocKey; rows: FillerRow[]; sellers: number; today: string; voiceTitle: string; auto: { label: string; value: string; source: string }[] }) {
  const uid = useId();
  const init = useMemo(() => initial(rows), [rows]);
  const [val, setVal] = useState(init.val);
  const [src, setSrc] = useState(init.src);
  const [cands, setCands] = useState(init.cands);
  const [voiceMsg, setVoiceMsg] = useState('');
  const party = PARTY[doc];
  const [cq, setCq] = useState('');
  const [hits, setHits] = useState<ClientHit[] | null>(null);
  const [cMsg, setCMsg] = useState('');
  const carry = useCarry();
  const [carryMsg, setCarryMsg] = useState('');
  const [idConsent, setIdConsent] = useState(false);
  const [idBusy, setIdBusy] = useState(false);
  const [idMsg, setIdMsg] = useState('');

  // Čo maklér zadal inde (v tomto formulári sa líši od ostatných), ide do pamäte stránky; z nej si iné dokumenty vezmú prázdne polia.
  useEffect(() => {
    if (!carry) return;
    const mine: Record<string, string> = {};
    for (const r of rows) {
      const k = r.def.key; const sc = src[k];
      if ((sc === 'rucne' || sc === 'hlas' || sc === 'klient' || sc === 'doklad') && isCarryKey(k) && (val[k] ?? '').trim()) mine[k] = val[k]!;
    }
    // Dátum podpisu rezervácie je dátum rezervačnej dohody v kúpnej zmluve, dátum podpisu kúpnej zmluvy je dátum prevodu v plnomocenstvách.
    if (src.sign_date === 'rucne' && (val.sign_date ?? '').trim()) {
      if (doc === 'rezervacia') mine.reservation_date = val.sign_date!;
      if (doc === 'kupna') mine.transfer_date = val.sign_date!;
    }
    carry.put(mine);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [val, src]);
  useEffect(() => {
    if (!carry) return;
    const r = carryInto(carry.store, rows.map((x) => x.def), { val, src, cands });
    if (!r) return;
    setVal(r.val); setSrc(r.src); setCands(r.cands);
    setCarryMsg(`Z iných dokumentov tohto náboru sa doplnilo alebo ponúklo ${r.n} ${udaje(r.n)}. Označené sú „z predošlého dokumentu“, skontrolujte ich.`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [carry?.store]);

  /** Fotka občianskeho preukazu strany: meno, adresa a dátum narodenia (rodné číslo a číslo dokladu sa nečítajú). */
  const readId = async (file: File | undefined) => {
    if (!file || !party) return;
    if (!idConsent) { setIdMsg('Potvrďte, že osoba so spracovaním fotky súhlasila.'); return; }
    setIdMsg(''); setIdBusy(true);
    try {
      const body = new FormData();
      body.set('photo', await shrinkPhoto(file), 'doklad.jpg');
      body.set('consent', '1');
      const res = await fetch('/crm/klienti/precitat-doklad/', { method: 'POST', body });
      const data = (await res.json().catch(() => null)) as { values?: { full_name?: string; address?: string; birth_date?: string }; error?: string } | null;
      if (!res.ok || !data?.values) { setIdMsg(data?.error ?? 'Čítanie z fotky sa nepodarilo.'); return; }
      const r = applyIdToParty(party.prefix, data.values, rows.map((x) => x.def.key), { val, src, cands });
      setVal(r.val); setSrc(r.src); setCands(r.cands);
      setIdMsg(r.n ? `Z fotky sa vyplnilo ${r.n} ${udaje(r.n)} (meno, adresa, dátum narodenia). Skontrolujte ich nižšie, rodné číslo a číslo dokladu doplňte ručne.` : 'Z fotky sa nič nepodarilo prečítať.');
    } catch { setIdMsg('Fotku sa nepodarilo spracovať. Skúste inú.'); } finally { setIdBusy(false); }
  };
  const searchClients = async (text: string) => {
    setCq(text);
    if (text.trim().length < 2) { setHits(null); setCMsg(''); return; }
    try {
      const res = await fetch(`/crm/nabory/${id}/zmluvy/klienti/?q=${encodeURIComponent(text.trim())}`, { headers: { accept: 'application/json' } });
      const body = (await res.json()) as { clients?: ClientHit[]; error?: string };
      if (!res.ok) { setHits(null); setCMsg(body.error ?? 'Klientov sa nepodarilo načítať.'); return; }
      setHits(body.clients ?? []); setCMsg('');
    } catch { setHits(null); setCMsg('Klientov sa nepodarilo načítať.'); }
  };
  /** Vybraný klient prepíše polia tejto strany (kupujúci, nájomca, záujemca); zdroj „od klienta“. Rodné číslo a doklad si klient v CRM nenesie, zadajú sa ručne. */
  const pickClient = (c: ClientHit) => {
    if (!party) return;
    const r = applyClientToParty(party.prefix, c, rows.map((x) => x.def.key), { val, src, cands });
    const nv = r.val, ns = r.src, nc = r.cands, n = r.n;
    setVal(nv); setSrc(ns); setCands(nc);
    setCMsg(`Z klienta „${c.name}“ sa vložilo ${n} ${udaje(n)}. Skontrolujte ich nižšie, rodné číslo doplňte ručne.`);
    setHits(null); setCq('');
  };

  const visible = (d: FieldDef) => !d.when || d.when.in.includes(val[d.when.key] ?? '');
  const shown = rows.filter((r) => visible(r.def));
  const conflictOf = (k: string) => (cands[k]?.length ?? 0) > 1 && !(val[k] ?? '').trim();
  const conflicts = shown.filter((r) => conflictOf(r.def.key));
  const missing = shown.filter((r) => !(val[r.def.key] ?? '').trim() && !conflictOf(r.def.key));

  const edit = (k: string, v: string) => { setVal((s) => ({ ...s, [k]: v })); setSrc((s) => ({ ...s, [k]: v.trim() ? 'rucne' : null })); };
  const pick = (k: string, c: Cand) => { setVal((s) => ({ ...s, [k]: c.value })); setSrc((s) => ({ ...s, [k]: c.source })); };

  /** Hlas dopĺňa len prázdne polia; ak sa líši od hodnoty, ktorú už pole má, vznikne konflikt a vyberá maklér. */
  const applyVoice = (values: Record<string, string | string[]>) => {
    let added = 0; let clashes = 0;
    const nv = { ...val }; const ns = { ...src }; const nc = { ...cands };
    for (const [k, raw] of Object.entries(values)) {
      const def = rows.find((r) => r.def.key === k)?.def;
      const v = Array.isArray(raw) ? raw[0] : raw;
      if (!def || def.sensitive || !v) continue;
      const cur = nv[k] ?? '';
      const existing = nc[k] ?? [];
      if (!cur.trim() && existing.length <= 1) { nv[k] = v; ns[k] = 'hlas'; added += 1; continue; }
      if (cur.trim() && same(cur, v)) continue;
      if (!existing.some((c) => same(c.value, v))) {
        const base: Cand[] = existing.length ? existing : cur.trim() ? [{ value: cur, source: ns[k] ?? 'rucne' }] : [];
        nc[k] = [...base, { value: v, source: 'hlas' }];
        nv[k] = ''; ns[k] = null; clashes += 1;
      }
    }
    setVal(nv); setSrc(ns); setCands(nc);
    setVoiceMsg(`Z nahrávky sa doplnilo ${added} ${udaje(added)}${clashes ? `, ${clashes} sa líši od toho, čo už Rozia vie. Vyberte správnu hodnotu.` : '.'} Skontrolujte ich nižšie.`);
  };

  const missingIn = (g: string) => shown.filter((r) => r.def.group === g && !(val[r.def.key] ?? '').trim() && !r.def.sensitive).length;
  const groups = [...new Set(shown.map((r) => r.def.group))].sort((a, b) => Number(missingIn(b) > 0) - Number(missingIn(a) > 0));
  const plain = groups.filter((g) => !g.startsWith(PROP_GROUP) && !g.includes('firma alebo SZČO') && !g.includes('Druh'));
  const firstOpen = plain.find((g) => missingIn(g) > 0);
  return (
    <div className="mt-3 space-y-4">
      <VoiceCapture
        endpoint={`/crm/nabory/${id}/zmluvy/hlas/`}
        extra={{ doc, sellers: String(sellers) }}
        title={`Nadiktovať údaje: ${voiceTitle}`}
        lead={`Nahovorte napríklad ${VOICE_EXAMPLE[doc] ?? 'kupujúceho, cenu, zálohu, úschovu a lehoty'}. Rozia záznam prepíše a vyplní len to, čo je jasne povedané. Rodné čísla ani čísla účtov nenahovárajte, zadáte ich nižšie.`}
        hint="Údaj z nahrávky sa nikdy nepoužije bez vašej kontroly. Ak sa líši od údaja z LV alebo náboru, vyberiete správny."
        onResult={(values) => applyVoice(values)}
      />
      {voiceMsg && <p role="status" className="rounded-xl bg-info-bg p-3">{voiceMsg}</p>}

      {party && (
        <section className="rounded-xl border border-subtle p-3">
          <label htmlFor={`${uid}-klient`} className="block text-lg font-semibold">Vybrať {party.label} z klientov</label>
          <p className="mb-2 text-base text-muted">Napíšte meno, telefón alebo e-mail. Ukážu sa len klienti, ku ktorým máte prístup, údaje sa nemusia prepisovať.</p>
          <input id={`${uid}-klient`} type="search" value={cq} onChange={(e) => void searchClients(e.target.value)} autoComplete="off" placeholder="Hľadať klienta" className={inputStyles} />
          {hits && hits.length === 0 && <p className="mt-2 text-base">Nikto nezodpovedá. Údaje zadajte nižšie ručne alebo hlasom.</p>}
          {hits && hits.length > 0 && (
            <ul className="mt-2 space-y-1.5">
              {hits.map((c) => (
                <li key={c.id}>
                  <button type="button" onClick={() => pickClient(c)} className="flex min-h-11 w-full flex-col items-start rounded-lg bg-white px-3 py-1.5 text-left ring-1 ring-subtle hover:bg-green-50">
                    <span className="text-base font-semibold">{c.name}{c.company ? ' (firma)' : ''}</span>
                    <span className="text-base text-muted">{[c.phone, c.email, c.address].filter(Boolean).join(' · ') || 'bez kontaktu'}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {cMsg && <p role="status" className="mt-2 rounded-xl bg-info-bg p-3 text-base">{cMsg}</p>}
        </section>
      )}

      {carryMsg && <p role="status" className="rounded-xl bg-info-bg p-3">{carryMsg}</p>}
      {party && (
        <section className="rounded-xl border border-subtle p-3">
          <h3 className="text-lg font-semibold">Vyplniť {party.label} z fotky občianskeho preukazu</h3>
          <label className="mt-1 flex cursor-pointer items-start gap-3 text-base">
            <input type="checkbox" checked={idConsent} onChange={(e) => setIdConsent(e.target.checked)} className="mt-1 size-5" />
            <span>Osoba súhlasila, aby sa fotka jej občianskeho preukazu odoslala na prečítanie externej službe AI. Fotka sa neukladá, rodné číslo a číslo dokladu sa nečítajú.</span>
          </label>
          <label className={'mt-2 inline-flex min-h-11 items-center gap-2 rounded-xl border-2 border-green-950 bg-white px-5 font-semibold ' + (idConsent && !idBusy ? 'cursor-pointer' : 'cursor-not-allowed opacity-50')}>
            {idBusy ? 'Čítam fotku…' : 'Odfotiť alebo vybrať fotku'}
            <input type="file" accept="image/*" capture="environment" className="sr-only" disabled={!idConsent || idBusy}
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void readId(f); }} />
          </label>
          {idMsg && <p role="status" className="mt-2 rounded-xl bg-info-bg p-3 text-base">{idMsg}</p>}
        </section>
      )}

      <details className="rounded-xl border border-subtle p-3">
        <summary className="min-h-11 cursor-pointer text-lg font-semibold">Čo Rozia doplní sama ({auto.length})</summary>
        <dl className="mt-2 space-y-2">
          {auto.map((a) => (
            <div key={a.label}>
              <dt className="text-base font-medium">{a.label} <span className="font-normal text-muted">({a.source})</span></dt>
              <dd className="text-base">{a.value}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-2 text-muted">Údaje klienta a vlastníkov opravíte v karte Strany náboru, údaje o nehnuteľnosti nahraním LV alebo v pracovnom liste.</p>
      </details>

      <form method="post" action={`/crm/nabory/${id}/zmluvy/vytvorit/`} className="space-y-5">
        <input type="hidden" name="doc" value={doc} />
        <input type="hidden" name="sellers" value={sellers} />
        <p className="rounded-xl bg-green-50 p-3 text-base">
          {conflicts.length > 0
            ? <><strong>Vyberte správnu hodnotu pri {conflicts.length} {conflicts.length === 1 ? 'údaji' : 'údajoch'}</strong> (zdroje sa líšia). </>
            : null}
          {missing.length > 0 ? <>{missing.length === 1 ? 'Chýba' : missing.length < 5 ? 'Chýbajú' : 'Chýba'} {missing.length} {udaje(missing.length)}, vo Worde ostanú bodkované. </> : <>Všetky údaje sú vyplnené. </>}
          Pod každým poľom vidíte, odkiaľ hodnota je.
        </p>
        {groups.map((g) => {
          const isProp = g.startsWith(PROP_GROUP);
          const gap = isProp ? rows.filter((r) => r.def.group === g && (r.cands.length !== 1)).length : 0;
          const wrap = !isProp && !g.includes('firma alebo SZČO');
          const gConflict = wrap && shown.some((r) => r.def.group === g && conflictOf(r.def.key));
          const fs = (
          <fieldset key={g} className={isProp ? 'mt-3 rounded-xl border border-subtle p-3 sm:p-4' : wrap ? 'mt-2' : 'rounded-xl border border-subtle p-3 sm:p-4'}>
            <legend className={wrap ? 'sr-only' : 'px-1 text-lg font-semibold'}>{g}{missingIn(g) > 0 ? <span className="ml-2 text-base font-normal text-muted">({missingIn(g)} {udaje(missingIn(g))} chýba)</span> : null}</legend>
            <div className="grid gap-4 sm:grid-cols-2">
              {shown.filter((r) => r.def.group === g).map(({ def }) => {
                const k = def.key; const fid = `${uid}-${k}`; const conflict = conflictOf(k); const empty = !(val[k] ?? '').trim();
                const s = src[k];
                return (
                  <div key={k} className={def.key === 'encumbrances' ? 'sm:col-span-2' : ''}>
                    <label htmlFor={fid} className="mb-1.5 block text-base font-medium">{def.label}</label>
                    {conflict && (
                      <div role="group" aria-label={`Vyberte hodnotu: ${def.label}`} className="mb-2 space-y-1.5 rounded-xl bg-warning-bg p-2 ring-1 ring-warning">
                        <p className="flex items-center gap-2 text-base font-semibold"><AlertTriangle aria-hidden className="size-5" /> Zdroje sa líšia, vyberte:</p>
                        {(cands[k] ?? []).map((c) => (
                          <label key={c.source + c.value} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg bg-white px-3 ring-1 ring-subtle">
                            <input type="radio" name={`${uid}-pick-${k}`} onChange={() => pick(k, c)} className="size-5 accent-green-950" />
                            <span><strong>{c.value}</strong> <span className="text-muted">({SOURCE_LABEL[c.source]})</span></span>
                          </label>
                        ))}
                      </div>
                    )}
                    {def.kind === 'choice' ? (
                      <select id={fid} name={`f_${k}`} value={val[k] ?? ''} onChange={(e) => edit(k, e.target.value)} className={inputStyles}>
                        <option value="">— nevybrané (ostane bodkované) —</option>
                        {def.options!.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
                      </select>
                    ) : (def.max ?? 0) > 200 ? (
                      <textarea id={fid} name={`f_${k}`} value={val[k] ?? ''} onChange={(e) => edit(k, e.target.value)} rows={4} maxLength={def.max} data-voice={s === 'hlas' ? '1' : undefined} className={inputStyles} />
                    ) : (
                      <input
                        id={fid} name={`f_${k}`} value={val[k] ?? ''} onChange={(e) => edit(k, e.target.value)}
                        type={def.kind === 'date' ? 'date' : def.kind === 'time' ? 'time' : 'text'}
                        inputMode={def.kind === 'money' || def.kind === 'number' ? 'decimal' : def.kind === 'int' ? 'numeric' : undefined}
                        placeholder={def.placeholder} maxLength={def.kind === 'text' ? (def.max ?? 200) : 40}
                        autoComplete="off" data-voice={s === 'hlas' ? '1' : undefined} className={inputStyles}
                      />
                    )}
                    {def.suggestDate && (
                      <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label={`Rýchly výber: ${def.label}`}>
                        {dateChips(def.suggestDate, val[def.suggestDate.from ?? ''] || today).map((c) => (
                          <button key={c.label} type="button" onClick={() => edit(k, c.value)} aria-pressed={(val[k] ?? '') === c.value}
                            className="min-h-11 rounded-xl border-2 border-subtle bg-white px-3 text-base hover:border-green-950 aria-pressed:border-green-950 aria-pressed:bg-green-50">{c.label}</button>
                        ))}
                      </div>
                    )}
                    {def.suggest && (
                      <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label={`Rýchly výber: ${def.label}`}>
                        {def.suggest.map((o) => (
                          <button key={o} type="button" onClick={() => edit(k, o)} aria-pressed={(val[k] ?? '') === o}
                            className="min-h-11 rounded-xl border-2 border-subtle bg-white px-3 text-base hover:border-green-950 aria-pressed:border-green-950 aria-pressed:bg-green-50">{o}</button>
                        ))}
                      </div>
                    )}
                    <p className="mt-1 text-base">
                      {conflict ? <span className={`${badge} bg-warning-bg text-green-950 ring-warning`}>Treba vybrať</span>
                        : empty ? <span className={`${badge} bg-white text-muted ring-subtle`}>Chýba, ostane bodkované</span>
                          : s ? <span className={`${badge} ${s === 'hlas' ? 'bg-info-bg' : 'bg-green-50'} text-green-950 ring-subtle`}>{SOURCE_LABEL[s][0]!.toUpperCase() + SOURCE_LABEL[s].slice(1)}</span> : null}
                      {def.kind === 'date' && !empty && skDate(val[k]) ? <span className="ml-2 text-muted">{skDate(val[k])}</span> : null}
                      {def.hint && <span className="ml-2 hidden text-muted sm:inline">{def.hint}</span>}
                      {k === 'encumbrances' && cands[k]?.[0]?.value === 'žiadne' && s === 'lv' ? <span className="ml-2 text-muted">V časti C sme nič nenašli. Overte na aktuálnom LV.</span> : null}
                    </p>
                  </div>
                );
              })}
            </div>
          </fieldset>
          );
          return isProp ? (
            <details key={g} open={shown.some((r) => r.def.group === g && conflictOf(r.def.key))} className="rounded-xl border border-subtle p-3">
              <summary className="min-h-11 cursor-pointer text-lg font-semibold">Opis nehnuteľnosti v zmluve{gap > 0 ? ` (${gap} ${udaje(gap)} na doplnenie alebo kontrolu)` : ' (všetko vyplnené)'}</summary>
              <p className="mt-1 text-base text-muted">Obec, parcely, číslo LV a ďalšie údaje, ktoré sa píšu do zmluvy. Čo sa nehodí (napr. mestská časť mimo Bratislavy a Košíc, druhá parcela), sa z dokumentu vynechá aj s okolitým textom.</p>
              {fs}
            </details>
          ) : g.includes('firma alebo SZČO') ? (
            <details key={g} open={rows.some((r) => r.def.group === g && (val[r.def.key] ?? '').trim() !== '')} className="rounded-xl border border-subtle p-3">
              <summary className="min-h-11 cursor-pointer text-lg font-semibold">{g}</summary>
              <p className="mt-1 text-base text-muted">Vyplňte len ak je stranou firma alebo SZČO. Obchodné meno nahradí meno osoby v dokumente.</p>
              {fs}
            </details>
          ) : (
            <details key={g} open={gConflict || g === firstOpen} className="rounded-xl border border-subtle p-3">
              <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-3 text-lg font-semibold">
                {g}
                {gConflict ? <span className={`${badge} bg-warning-bg text-green-950 ring-warning`}>Treba vybrať</span>
                  : missingIn(g) > 0 ? <span className="text-base font-normal text-muted">{missingIn(g)} {udaje(missingIn(g))} chýba</span>
                    : <span className="text-base font-normal text-muted">vyplnené</span>}
              </summary>
              {fs}
            </details>
          );
        })}
        <p className="text-base text-muted">Rodné čísla a doklady sa len vložia do Wordu a neukladajú sa. Ostatné údaje sa po stiahnutí uložia k náboru pre ďalšie dokumenty a zmažú sa pri anonymizácii.</p>
        <div className="sticky bottom-0 z-10 -mx-1 bg-white/95 px-1 py-2">
        <button type="submit" disabled={conflicts.length > 0} className={submit}><FileDown aria-hidden className="size-5" /> Stiahnuť Word</button>
        {conflicts.length > 0 && <p role="status" className="text-base">Najprv vyberte správnu hodnotu pri označených poliach, Rozia nehádže.</p>}
        </div>
      </form>
    </div>
  );
}
