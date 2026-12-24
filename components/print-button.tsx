'use client';

import { useState } from 'react';
import { FileDown } from 'lucide-react';
import { Button } from './ui/button';
import { cn } from '@/lib/cn';

/** Dotykové zariadenie (iPhone, tablet, appka z plochy): window.print() tam často nič neurobí, preto sa robí skutočný PDF súbor. */
function isTouchDevice(): boolean {
  return window.matchMedia('(pointer: coarse)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function fileName(): string {
  const base = (document.title.split('|')[0] ?? '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `${base || 'rozia'}.pdf`;
}

async function savePdf(): Promise<File> {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas-pro'), import('jspdf')]);
  const root = (document.querySelector('main') ?? document.body) as HTMLElement;
  const canvas = await html2canvas(root, {
    scale: Math.min(2, window.devicePixelRatio || 1),
    backgroundColor: '#ffffff',
    useCORS: true,
    ignoreElements: (el) => el.classList.contains('no-print') || el.tagName === 'HEADER' || el.tagName === 'FOOTER',
  });
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const margin = 8;
  const w = pageW - 2 * margin;
  const h = pageH - 2 * margin;
  const slicePx = Math.floor((canvas.width * h) / w); // výška strany v pixeloch plátna
  for (let y = 0, page = 0; y < canvas.height; y += slicePx, page++) {
    const part = document.createElement('canvas');
    part.width = canvas.width;
    part.height = Math.min(slicePx, canvas.height - y);
    part.getContext('2d')!.drawImage(canvas, 0, y, canvas.width, part.height, 0, 0, canvas.width, part.height);
    if (page > 0) pdf.addPage();
    pdf.addImage(part.toDataURL('image/jpeg', 0.92), 'JPEG', margin, margin, w, (part.height * w) / canvas.width);
  }
  return new File([pdf.output('blob')], fileName(), { type: 'application/pdf' });
}

function download(file: File): void {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Zdieľanie (Uložiť do Súborov). true = hotovo alebo zrušené používateľom; false = prehliadač ho odmietol (iOS chce ťuknutie krátko predtým). */
async function share(file: File): Promise<boolean> {
  if (!navigator.canShare?.({ files: [file] })) {
    download(file);
    return true;
  }
  try {
    await navigator.share({ files: [file], title: file.name });
    return true;
  } catch (e) {
    return e instanceof DOMException && e.name === 'AbortError';
  }
}

/** compact: na mobile len ikona (text ostáva pre čítačku obrazovky), od šírky sm aj s textom. */
export function PrintButton({ children, compact = false }: { children: string; compact?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ready, setReady] = useState<File | null>(null);

  async function onClick() {
    setError('');
    setReady(null);
    if (!isTouchDevice()) return window.print();
    setBusy(true);
    try {
      const file = await savePdf();
      // Po dlhšom generovaní iOS zdieľanie odmietne: PDF ostáva pripravené a uloží sa druhým ťuknutím.
      if (!(await share(file))) setReady(file);
    } catch {
      setError('PDF sa nepodarilo vytvoriť. Skúste to znova.');
    } finally {
      setBusy(false);
    }
  }

  async function onSave() {
    if (!ready) return;
    if (await share(ready)) return setReady(null);
    download(ready);
  }

  return (
    <>
      <Button type="button" variant="secondary" className={cn('no-print', compact && 'px-3 sm:px-5')} disabled={busy} onClick={onClick}>
        <FileDown aria-hidden className="size-5" />
        {compact ? <span className="sr-only sm:not-sr-only">{busy ? 'Pripravujem PDF…' : children}</span> : busy ? 'Pripravujem PDF…' : children}
      </Button>
      {ready && (
        <Button type="button" className="no-print" onClick={onSave}>
          <FileDown aria-hidden className="size-5" />
          Uložiť PDF
        </Button>
      )}
      {error && <p role="alert" className="no-print text-base text-red-700">{error}</p>}
    </>
  );
}
