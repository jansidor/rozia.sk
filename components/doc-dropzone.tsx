'use client';

import { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { inputStyles } from '@/components/ui/field';
import { LvAutoRead } from '@/components/lv-autoread';
import { FILE_KIND_LABEL, MAX_FILE_BYTES, MAX_FORM_FILE_BYTES, fileExtFromName, formatSize, type FileKind } from '@/lib/crm/legal';

type Phase = 'idle' | 'uploading' | 'ready' | 'saving' | 'error';

/**
 * Plocha na presunutie súboru (Dokumentácia). Súbor sa po pustení alebo výbere hneď nahrá priamo do súkromného úložiska odkazom
 * z /crm/dokumentacia/priprava/ (do 20 MB, bez limitu Vercelu); potom ho server potvrdí v /nahrat/, skontroluje podľa obsahu a zapíše.
 * Pri bloku s viacerými druhmi (podklady k právnej požiadavke) sa po nahratí ešte potvrdí druh, poznámka a čítanie LV.
 */
export function DocDropzone({ id, mandateId, backTo, kinds, defaultKind, withLv, disabledReason }: {
  id: string; mandateId: string; backTo: string; kinds: FileKind[]; defaultKind: FileKind; withLv?: boolean; disabledReason?: string;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [percent, setPercent] = useState(0);
  const [error, setError] = useState('');
  const [over, setOver] = useState(false);
  const [path, setPath] = useState('');
  const [name, setName] = useState('');
  const [size, setSize] = useState(0);
  const [kind, setKind] = useState<FileKind>(defaultKind);
  const confirmStep = kinds.length > 1;

  // Bloky bez výberu druhu sa po nahratí uložia samé.
  useEffect(() => {
    if (phase === 'ready' && !confirmStep && path) { setPhase('saving'); formRef.current?.requestSubmit(); }
  }, [phase, confirmStep, path]);

  const fail = (message: string) => { setError(message); setPhase('error'); setPath(''); if (inputRef.current) inputRef.current.value = ''; };

  // Záloha: ak priame nahratie zlyhá (úložisko, spojenie) a súbor má do 4 MB, pošle sa cez formulár ako doteraz.
  const fallback = (file: File, message: string) => {
    if (file.size > MAX_FORM_FILE_BYTES || !formRef.current) return fail(message);
    setPath(''); setPhase('saving');
    const form = formRef.current;
    form.enctype = 'multipart/form-data';
    setTimeout(() => form.requestSubmit(), 0);
  };

  const start = async (file: File) => {
    setError(''); setPath(''); setName(file.name); setSize(file.size); setPercent(0);
    if (file.size === 0) return fail('Súbor je prázdny.');
    if (file.size > MAX_FILE_BYTES) return fail(`Súbor má ${formatSize(file.size)}, najviac je 20 MB.`);
    if (!fileExtFromName(file.name)) return fail('Nahrať sa dá len PDF, Word (.docx), JPG alebo PNG.');
    setPhase('uploading');
    let prep: { path?: string; url?: string; chyba?: string };
    try {
      const res = await fetch('/crm/dokumentacia/priprava/', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mandate: mandateId, kind: confirmStep ? kind : defaultKind, name: file.name, size: file.size }),
      });
      prep = await res.json().catch(() => ({}));
      if (!res.ok || !prep.path || !prep.url) {
        const msg = prep.chyba ?? 'Nahrávanie sa nepodarilo pripraviť. Skúste to znova.';
        return res.status >= 500 ? fallback(file, msg) : fail(msg);
      }
    } catch {
      return fallback(file, 'Nie je spojenie so serverom. Skúste to znova.');
    }
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';
    const body = new FormData();
    body.append('cacheControl', '3600');
    body.append('', file);
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', prep.url);
    xhr.setRequestHeader('apikey', key);
    if (key.startsWith('eyJ')) xhr.setRequestHeader('Authorization', `Bearer ${key}`);
    xhr.setRequestHeader('x-upsert', 'false');
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) setPercent(Math.round((e.loaded / e.total) * 100)); };
    xhr.onerror = () => fallback(file, 'Nahrávanie prerušilo spojenie. Skúste to znova.');
    xhr.ontimeout = () => fail('Nahrávanie trvalo príliš dlho. Skúste to znova.');
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) { setPercent(100); setPath(prep.path ?? ''); setPhase('ready'); }
      else if (xhr.status === 413) fail('Súbor je väčší ako 20 MB.');
      else fallback(file, 'Súbor sa nepodarilo uložiť. Skúste to znova.');
    };
    xhr.send(body);
  };

  const onPick = () => { const f = inputRef.current?.files?.[0]; if (f && phase !== 'uploading' && phase !== 'saving') void start(f); };
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault(); setOver(false);
    const f = e.dataTransfer.files?.[0];
    if (!f || !inputRef.current || phase === 'uploading' || phase === 'saving') return;
    const dt = new DataTransfer(); dt.items.add(f);
    inputRef.current.files = dt.files;
    inputRef.current.dispatchEvent(new Event('change', { bubbles: true }));
  };

  if (disabledReason) {
    return <div className="flex min-h-40 items-center justify-center rounded-2xl border-2 border-dashed border-subtle p-4 text-center text-muted">{disabledReason}</div>;
  }
  const busy = phase === 'uploading' || phase === 'saving';
  // Stav „ukladá sa“ sa nastavuje až pri odoslaní formulára (onSubmit). Z onClick tlačidla by React tlačidlo odstránil skôr, ako ho prehliadač odošle, a formulár by sa nikdy neodoslal.
  return (
    <form ref={formRef} id={`upload-${id}`} method="post" action="/crm/dokumentacia/nahrat/" onSubmit={() => setPhase('saving')} className="space-y-3">
      <input type="hidden" name="mandate" value={mandateId} />
      <input type="hidden" name="back" value={backTo} />
      <input type="hidden" name="path" value={path} />
      <input type="hidden" name="name" value={name} />
      {confirmStep ? (
        <div>
          <label htmlFor={`kind-${id}`} className="mb-1.5 block text-base font-medium">Druh dokumentu</label>
          <select id={`kind-${id}`} name="kind" value={kind} onChange={(e) => setKind(e.target.value as FileKind)} disabled={phase === 'uploading'} className={inputStyles}>
            {kinds.map((k) => <option key={k} value={k}>{FILE_KIND_LABEL[k]}</option>)}
          </select>
        </div>
      ) : <input type="hidden" name="kind" value={defaultKind} />}

      <label
        htmlFor={`file-${id}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={onDrop}
        className={`flex min-h-40 cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-4 text-center transition-colors ${over ? 'border-green-700 bg-green-50' : 'border-subtle hover:border-green-700'} ${busy ? 'pointer-events-none opacity-80' : ''}`}
      >
        <span className="flex size-10 items-center justify-center rounded-lg bg-surface text-muted"><Upload aria-hidden className="size-5" /></span>
        <span className="text-lg font-semibold">Presuňte súbor sem alebo kliknite pre nahranie</span>
        <span className="text-base text-muted">PDF, Word, JPG alebo PNG. Maximálna veľkosť súboru: 20 MB</span>
        <input ref={inputRef} id={`file-${id}`} name="file" type="file" className="sr-only" disabled={phase === 'uploading'}
          accept=".pdf,.docx,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={onPick} />
      </label>

      <div aria-live="polite" className="space-y-2">
        {phase === 'uploading' && (
          <div>
            <p className="flex items-center gap-2"><Loader2 aria-hidden className="size-4 animate-spin" /> Nahrávam {name} ({formatSize(size)}): {percent} %</p>
            <progress className="mt-1 h-2 w-full" max={100} value={percent} aria-label="Priebeh nahrávania" />
          </div>
        )}
        {phase === 'saving' && <p className="flex items-center gap-2"><Loader2 aria-hidden className="size-4 animate-spin" /> Ukladám dokument…</p>}
        {phase === 'error' && <p role="alert" className="flex items-start gap-2 text-danger"><AlertCircle aria-hidden className="mt-0.5 size-5 shrink-0" /> {error}</p>}
      </div>

      {withLv && <LvAutoRead formId={`upload-${id}`} />}

      {phase === 'ready' && confirmStep && (
        <div className="space-y-3 rounded-xl bg-surface p-3">
          <p className="flex items-start gap-2 font-semibold"><CheckCircle2 aria-hidden className="mt-0.5 size-5 shrink-0 text-success" /> {name} je nahraté. Potvrďte uloženie do dokumentácie.</p>
          <div>
            <label htmlFor={`note-${id}`} className="mb-1.5 block text-base font-medium">Poznámka (nepovinné, bez rodných čísel)</label>
            <input id={`note-${id}`} name="note" maxLength={300} className={inputStyles} />
          </div>
          <Button type="submit">Uložiť dokument</Button>
        </div>
      )}
    </form>
  );
}
