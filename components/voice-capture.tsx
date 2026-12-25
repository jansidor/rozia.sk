'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Mic, Square } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { inputStyles } from '@/components/ui/field';
import { addMandateNote } from '@/app/crm/actions';

/**
 * Hlasový záznam náboru: maklér nahrá hlas (alebo súbor, alebo vloží text), server ho prepíše a navrhne hodnoty pracovného listu.
 * Návrh sa len vloží do formulára (zvýraznené polia); uloží sa až tlačidlom Uložiť po kontrole makléra. Nahrávka sa neukladá.
 */
const MAX_SECONDS = 15 * 60;
const MAX_BYTES = 4 * 1024 * 1024;
type Values = Record<string, string | string[]>;
const OTHER = '__ine';

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

function formControls(form: HTMLFormElement, name: string): (HTMLInputElement | HTMLTextAreaElement)[] {
  return Array.from(form.elements).filter((e): e is HTMLInputElement | HTMLTextAreaElement => (e instanceof HTMLInputElement || e instanceof HTMLTextAreaElement) && e.name === name);
}

const isEmpty = (controls: (HTMLInputElement | HTMLTextAreaElement)[]) =>
  controls.every((c) => (c instanceof HTMLInputElement && (c.type === 'radio' || c.type === 'checkbox') ? !c.checked : c.value.trim() === ''));

/** Vloží návrh do formulára. Vyplnené polia nechá, ak nie je zapnuté prepísanie. Vráti počet zmenených polí. */
function applyValues(form: HTMLFormElement, values: Values, overwrite: boolean): number {
  let changed = 0;
  for (const [name, value] of Object.entries(values)) {
    const controls = formControls(form, name);
    if (controls.length === 0 || (!overwrite && !isEmpty(controls))) continue;
    const wanted = Array.isArray(value) ? value : [value];
    for (const c of controls) {
      if (c instanceof HTMLInputElement && (c.type === 'radio' || c.type === 'checkbox')) {
        c.checked = wanted.includes(c.value);
        c.closest('label')?.setAttribute('data-voice', '1');
      } else {
        c.value = wanted[0] ?? '';
        c.setAttribute('data-voice', '1');
      }
    }
    changed += 1;
  }
  return changed;
}

export function VoiceCapture({ mandateId, formId, endpoint, onResult, title = 'Hlasový záznam náboru', lead, extra, hint }: {
  mandateId?: string; formId?: string; endpoint?: string; title?: string; lead?: string;
  /** Ďalšie polia požiadavky (napr. dokument) a poznámka pod textom. */
  extra?: Record<string, string>; hint?: string;
  /** Ak je zadané, návrh sa nevkladá do pracovného listu, ale odovzdá sa rodičovi (nový nábor). */
  onResult?: (values: Values, transcript: string) => void;
}) {
  const uid = useId();
  const [consent, setConsent] = useState(false);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [audio, setAudio] = useState<Blob | null>(null);
  const [pasted, setPasted] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [transcript, setTranscript] = useState('');
  const [values, setValues] = useState<Values | null>(null);
  const [overwrite, setOverwrite] = useState(false);
  const [applied, setApplied] = useState<number | null>(null);
  const [done, setDone] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const stream = useRef<MediaStream | null>(null);

  useEffect(() => () => {
    if (timer.current) clearInterval(timer.current);
    stream.current?.getTracks().forEach((t) => t.stop());
  }, []);

  const stop = () => {
    if (timer.current) clearInterval(timer.current);
    if (recorder.current && recorder.current.state !== 'inactive') recorder.current.stop();
    setRecording(false);
  };

  const start = async () => {
    setError('');
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Tento prehliadač nevie nahrávať. Nahrajte súbor so záznamom alebo vložte text.');
      return;
    }
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.current = s;
      const rec = new MediaRecorder(s, { audioBitsPerSecond: 32_000 });
      chunks.current = [];
      rec.ondataavailable = (e) => { if (e.data.size > 0) chunks.current.push(e.data); };
      rec.onstop = () => {
        s.getTracks().forEach((t) => t.stop());
        setAudio(new Blob(chunks.current, { type: rec.mimeType || 'audio/webm' }));
      };
      recorder.current = rec;
      rec.start(1000);
      setSeconds(0);
      setAudio(null);
      setRecording(true);
      timer.current = setInterval(() => setSeconds((v) => {
        if (v + 1 >= MAX_SECONDS) stop();
        return v + 1;
      }), 1000);
    } catch {
      setError('Mikrofón sa nepodarilo zapnúť. Povoľte ho v prehliadači alebo nahrajte súbor.');
    }
  };

  const send = async () => {
    setError('');
    setApplied(null);
    if (audio && audio.size > MAX_BYTES) { setError('Záznam je väčší ako 4 MB. Nahrajte kratší.'); return; }
    if (audio && !consent) { setError('Potvrďte, že klient so záznamom súhlasil.'); return; }
    const body = new FormData();
    if (audio) { body.set('audio', audio, audio instanceof File && audio.name ? audio.name : 'zaznam'); body.set('consent', '1'); }
    if (pasted.trim()) body.set('transcript', pasted.trim());
    for (const [k, v] of Object.entries(extra ?? {})) body.set(k, v);
    setBusy(true);
    try {
      const res = await fetch(endpoint ?? `/crm/nabory/${mandateId}/hlas/`, { method: 'POST', body });
      const data = (await res.json().catch(() => ({}))) as { error?: string; transcript?: string; values?: Values };
      if (!res.ok || !data.values) { setError(data.error ?? 'Prepis sa nepodaril.'); return; }
      setTranscript(data.transcript ?? '');
      if (onResult) { onResult(data.values, data.transcript ?? ''); setDone(true); } else setValues(data.values);
      setAudio(null);
      setPasted('');
    } catch {
      setError('Spojenie so serverom zlyhalo. Skúste to znova.');
    } finally {
      setBusy(false);
    }
  };

  const apply = () => {
    const form = formId ? document.getElementById(formId) : null;
    if (!(form instanceof HTMLFormElement) || !values) return;
    const n = applyValues(form, values, overwrite);
    setApplied(n);
    form.querySelector('[data-voice]')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };

  const count = values ? Object.keys(values).filter((k) => !k.endsWith(OTHER)).length : 0;
  const hasInput = Boolean(audio) || pasted.trim().length > 0;

  return (
    <section className="no-print mb-6 rounded-2xl border-2 border-green-950 bg-white p-4 shadow-card sm:p-6" aria-labelledby={`hlas-h-${uid}`}>
      <h2 id={`hlas-h-${uid}`} className="text-lg font-semibold">{title}</h2>
      <p className="mt-1 text-muted">{lead ?? (onResult ? 'Nahovorte typ nehnuteľnosti, klienta, adresu a kataster. Rozia záznam prepíše a navrhne vyplnenie formulára nižšie. Nábor sa založí až po vašej kontrole.' : 'Nahovorte, čo viete o nehnuteľnosti. Rozia záznam prepíše na text a navrhne vyplnenie listu. Nič sa neuloží, kým návrh neskontrolujete a nestlačíte Uložiť.')}</p>

      {hint && <p className="mt-2 text-base text-muted">{hint}</p>}
      <label className="mt-4 flex items-start gap-3">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1 size-5" />
        <span>Klient (majiteľ) vie o hlasovom zázname a súhlasil s ním. Záznam sa neukladá, prepis spracúvajú externé služby (OpenAI, Anthropic).</span>
      </label>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        {!recording
          ? <Button type="button" variant="secondary" onClick={start} disabled={!consent || busy}><Mic aria-hidden className="size-4" /> {audio ? 'Nahrať znova' : 'Nahrať záznam'}</Button>
          : <Button type="button" onClick={stop}><Square aria-hidden className="size-4" /> Zastaviť ({mmss(seconds)})</Button>}
        <label className="inline-flex min-h-11 cursor-pointer items-center rounded-lg border-2 border-control px-4 text-base font-medium hover:border-green-700">
          Alebo nahrať súbor
          <input type="file" accept="audio/*,.m4a,.mp3,.wav,.webm,.ogg,.mp4" className="sr-only" disabled={!consent || busy || recording}
            onChange={(e) => { const f = e.target.files?.[0]; if (f) { setAudio(f); setError(f.size > MAX_BYTES ? 'Súbor je väčší ako 4 MB.' : ''); } e.target.value = ''; }} />
        </label>
        {audio && !recording && <span className="text-muted">Pripravené: {mmss(seconds || 0)} · {(audio.size / 1024).toFixed(0)} kB</span>}
      </div>

      <div className="mt-4">
        <label htmlFor={`hlas-text-${uid}`} className="mb-1.5 block text-base font-medium">Alebo vložte hotový prepis či poznámky</label>
        <textarea id={`hlas-text-${uid}`} rows={3} maxLength={12000} value={pasted} onChange={(e) => setPasted(e.target.value)} className={inputStyles} />
      </div>

      <div className="mt-4"><Button type="button" onClick={send} disabled={busy || recording || !hasInput}>{busy ? 'Spracúvam…' : 'Prepísať a navrhnúť vyplnenie'}</Button></div>
      <p role="status" aria-live="polite" className="mt-3 text-danger">{error}</p>

      {done && <p role="status" className="mt-3 rounded-xl bg-info-bg p-3">{lead ? 'Návrh je pripravený nižšie. Skontrolujte ho a uložte.' : 'Návrh je vložený do formulára nižšie. Skontrolujte ho a doplňte, čo chýba.'}</p>}
      {values && !onResult && mandateId && (
        <div className="mt-4 space-y-4">
          <div>
            <label htmlFor={`hlas-prepis-${uid}`} className="mb-1.5 block text-base font-medium">Prepis (môžete upraviť a uložiť do poznámok)</label>
            <textarea id={`hlas-prepis-${uid}`} rows={5} value={transcript} onChange={(e) => setTranscript(e.target.value)} className={inputStyles} />
            <form action={addMandateNote} className="mt-2">
              <input type="hidden" name="id" value={mandateId} />
              <input type="hidden" name="body" value={`Hlasový záznam (prepis): ${transcript}`.slice(0, 2000)} />
              <Button type="submit" variant="secondary" size="sm">Uložiť prepis do poznámok náboru</Button>
            </form>
            <p className="mt-1 text-base text-muted">Do poznámky sa uloží najviac 2 000 znakov. Opustí stránku pracovného listu, nezabudnite si najprv uložiť list.</p>
          </div>
          <div className="rounded-xl bg-info-bg p-3">
            <p><strong>Návrh vyplnenia: {count} {count === 1 ? 'pole' : count >= 2 && count <= 4 ? 'polia' : 'polí'}.</strong> {count === 0 && 'V zázname sa nenašlo nič, čo by sa dalo bezpečne vyplniť.'}</p>
            {count > 0 && (
              <>
                <label className="mt-2 flex items-center gap-3"><input type="checkbox" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} className="size-5" /> Prepísať aj už vyplnené polia</label>
                <div className="mt-3"><Button type="button" onClick={apply}>Vložiť do pracovného listu</Button></div>
              </>
            )}
            {applied !== null && <p role="status" className="mt-3">Vložené do {applied} polí, sú označené zelene. Skontrolujte ich a list uložte.</p>}
          </div>
        </div>
      )}
    </section>
  );
}
