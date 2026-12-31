'use client';

import Link from '@/components/crm-link';
import { useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { inputStyles } from '@/components/ui/field';
import { importClients, previewClientImport } from '@/app/crm/actions';
import { MAX_IMPORT_BYTES, STATUS_LABEL, isImportStatus, rowsFromCsv, type ImportRow, type ImportStatus } from '@/lib/crm/client-import';

type Done = { imported: number; own: number; other: number; file: number; invalid: number };

/** Import klientov: súbor sa prečíta v prehliadači, databáza označí duplicity, maklér potvrdí a naimportujú sa len noví. */
export function ClientImport() {
  const [rows, setRows] = useState<ImportRow[] | null>(null);
  const [status, setStatus] = useState<ImportStatus[]>([]);
  const [error, setError] = useState('');
  const [done, setDone] = useState<Done | null>(null);
  const [pending, start] = useTransition();

  const onFile = async (file: File | undefined) => {
    setError(''); setRows(null); setDone(null);
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) { setError('Súbor je príliš veľký (najviac 1 MB).'); return; }
    const parsed = rowsFromCsv(await file.text());
    if (parsed.error !== undefined) { setError(parsed.error); return; }
    start(async () => {
      const r = await previewClientImport(parsed.rows);
      if ('error' in r) { setError(r.error); return; }
      const st = parsed.rows.map((_, i) => {
        const s = r.items.find((x) => x.idx === i + 1)?.status;
        return isImportStatus(s) ? s : 'invalid';
      });
      setRows(parsed.rows); setStatus(st);
    });
  };

  const fresh = status.filter((s) => s === 'new').length;
  const confirm = () => start(async () => {
    if (!rows) return;
    const r = await importClients(rows);
    if ('error' in r) { setError(r.error); return; }
    setDone(r.done); setRows(null);
  });

  return (
    <div className="space-y-5">
      <div>
        <label htmlFor="csv" className="mb-1.5 block text-base font-medium">Súbor CSV (z Excelu: Uložiť ako CSV)</label>
        <input id="csv" type="file" accept=".csv,text/csv,text/plain" disabled={pending} onChange={(e) => void onFile(e.target.files?.[0])} className={inputStyles} />
        <p className="mt-2 text-muted">Prvý riadok je hlavička: Meno (alebo Meno a Priezvisko), Telefón, E-mail, Adresa. Najviac 500 klientov naraz. Klienti sa pridajú vám.</p>
      </div>
      {pending && <p role="status" className="text-muted">Kontrolujem duplicity…</p>}
      {error && <p role="alert" className="rounded-xl border border-danger bg-danger-bg px-4 py-3 font-medium text-danger">{error}</p>}
      {done && (
        <div role="status" className="rounded-xl border border-success bg-green-50 px-4 py-3 text-success">
          <p className="font-semibold">Pridaných klientov: {done.imported}.</p>
          <p>Preskočených: {done.own + done.other + done.file + done.invalid} (už máte {done.own}, existuje inde v Rozii {done.other}, duplicita v súbore {done.file}, neúplné {done.invalid}).</p>
          <Link href="/crm/klienti/" className="mt-2 inline-block font-semibold underline">Prejsť na klientov</Link>
        </div>
      )}
      {rows && (
        <div>
          <p className="mb-3 font-semibold">{fresh} nových z {rows.length} riadkov. Ostatné sa preskočia.</p>
          <div className="overflow-x-auto rounded-2xl border border-subtle bg-white shadow-card">
            <table className="w-full text-left text-base">
              <thead><tr className="border-b border-subtle"><th className="p-3">Meno</th><th className="p-3">Telefón</th><th className="p-3">E-mail</th><th className="p-3">Výsledok</th></tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} className="border-b border-subtle last:border-0">
                    <td className="p-3">{r.full_name || '—'}</td><td className="p-3">{r.phone || '—'}</td><td className="p-3">{r.email || '—'}</td>
                    <td className={'p-3 ' + (status[i] === 'new' ? 'font-semibold text-success' : 'text-muted')}>{STATUS_LABEL[status[i] ?? 'invalid']}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex flex-wrap gap-3">
            <Button type="button" disabled={pending || fresh === 0} onClick={confirm}>Pridať {fresh} nových klientov</Button>
            <Button type="button" variant="secondary" disabled={pending} onClick={() => { setRows(null); setError(''); }}>Zrušiť</Button>
          </div>
        </div>
      )}
    </div>
  );
}
