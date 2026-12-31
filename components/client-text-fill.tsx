'use client';

import { useState } from 'react';
import { FileText, Loader2 } from 'lucide-react';

const FIELDS = [
  { key: 'full_name', label: 'Meno' },
  { key: 'phone', label: 'Telefón' },
  { key: 'email', label: 'E-mail' },
  { key: 'address', label: 'Adresa' },
  { key: 'birth_date', label: 'Dátum narodenia' },
] as const;

const MAX_CHARS = 12_000;

/**
 * Vyplnenie polí formulára klienta z vloženého textu alebo Word súboru (.docx). Text ani súbor sa na serveri neukladá a neloguje.
 * Údaje len predvyplnia polia (podľa id) a maklér ich skontroluje a uloží sám tlačidlom formulára.
 */
export function ClientTextFill() {
  const [consent, setConsent] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [filled, setFilled] = useState<{ label: string; was: string }[]>([]);

  async function run(file?: File) {
    if (!consent) { setError('Potvrďte, že klient so spracovaním údajov súhlasil.'); return; }
    if (!file && !text.trim()) { setError('Vložte text alebo vyberte Word súbor (.docx).'); return; }
    if (!file && text.length > MAX_CHARS) { setError('Text je príliš dlhý. Vložte len časť s údajmi klienta (najviac 12 000 znakov).'); return; }
    setError(''); setFilled([]); setBusy(true);
    try {
      const body = new FormData();
      if (file) body.set('file', file, 'dokument.docx'); else body.set('text', text);
      body.set('consent', '1');
      const res = await fetch('/crm/klienti/precitat-text/', { method: 'POST', body });
      const data = (await res.json().catch(() => null)) as { values?: Record<string, string>; error?: string } | null;
      if (!res.ok || !data?.values) { setError(data?.error ?? 'Čítanie textu sa nepodarilo.'); return; }
      const done: { label: string; was: string }[] = [];
      for (const f of FIELDS) {
        const v = data.values[f.key];
        const input = document.getElementById(f.key) as HTMLInputElement | null;
        if (!v || !input) continue;
        done.push({ label: f.label, was: input.value && input.value !== v ? input.value : '' });
        input.value = v;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      setFilled(done);
      if (file === undefined) setText('');
    } catch {
      setError('Text sa nepodarilo spracovať. Skúste to znova.');
    } finally {
      setBusy(false);
    }
  }

  const ready = consent && !busy;
  return (
    <fieldset className="space-y-3 rounded-2xl bg-green-50 p-4 ring-1 ring-subtle">
      <legend className="px-1 font-semibold">Vyplniť z textu alebo Wordu</legend>
      <label className="flex cursor-pointer items-start gap-3">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1 size-5" />
        <span>Klient súhlasil, aby sa jeho údaje v texte odoslali na prečítanie externej službe AI (Anthropic). Text ani súbor sa neukladá, rodné číslo a číslo dokladu sa pred odoslaním vymažú. Údaje po prečítaní skontrolujte.</span>
      </label>
      <div>
        <label htmlFor="client-text" className="mb-1 block font-semibold">Vložený text (e-mail, poznámka)</label>
        <textarea id="client-text" rows={4} value={text} onChange={(e) => setText(e.target.value)} maxLength={MAX_CHARS + 500} disabled={busy}
          className="w-full rounded-xl border border-subtle bg-white px-4 py-3 text-base" />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={!ready || !text.trim()} onClick={() => void run()}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border-2 border-green-950 bg-white px-5 font-semibold disabled:cursor-not-allowed disabled:opacity-60">
          {busy ? <Loader2 aria-hidden className="size-5 animate-spin" /> : <FileText aria-hidden className="size-5" />} {busy ? 'Čítam…' : 'Vyplniť z textu'}
        </button>
        <label className={'inline-flex min-h-11 items-center gap-2 rounded-xl border-2 border-green-950 bg-white px-5 font-semibold ' + (ready ? 'cursor-pointer' : 'cursor-not-allowed opacity-60')}>
          <FileText aria-hidden className="size-5" /> Vybrať Word (.docx)
          <input type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" className="sr-only" disabled={!ready}
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void run(f); }} />
        </label>
      </div>
      {error && <p role="alert" className="rounded-xl border border-danger bg-danger-bg px-4 py-3 font-medium text-danger">{error}</p>}
      {filled.length > 0 && (
        <div role="status" className="rounded-xl bg-white px-4 py-3">
          <p className="font-semibold">Predvyplnené: {filled.map((f) => f.label).join(', ')}. Skontrolujte a uložte tlačidlom nižšie.</p>
          {filled.filter((f) => f.was).map((f) => <p key={f.label} className="text-muted">{f.label}: pôvodne „{f.was}“ je prepísané.</p>)}
        </div>
      )}
    </fieldset>
  );
}
