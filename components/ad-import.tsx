'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { DownloadCloud } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { uploadPhoto } from '@/lib/crm/photo-resize';
import type { OfferItem } from '@/lib/crm/web-offer';

const URL_IMPORT = '/crm/inzeraty/nacitat/';

/** Načítanie dnešnej ponuky z realitynb.sk (admin). Beží v prehliadači po jednej ponuke, dá sa prerušiť a zopakovať, existujúce inzeráty neprepíše. */
export function AdImport() {
  const router = useRouter();
  const [state, setState] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);

  useEffect(() => {
    if (!running) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [running]);

  /** Vráti problém (alebo null) a či inzerát vznikol. */
  async function one(item: OfferItem): Promise<{ saved: boolean; problem: string | null }> {
    const res = await fetch(URL_IMPORT, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: item.path, status: item.status, propertyType: item.propertyType }) });
    const body = (await res.json()) as { id?: string | null; photos?: string[]; error?: string };
    if (!res.ok || !body.id) return { saved: false, problem: body.error ?? 'nenačítané' };
    const photos = (body.photos ?? []).map((path, i) => ({ path, i }));
    let lost = 0;
    const id = body.id;
    // Prvá (hlavná) samostatne, ostatné po troch naraz.
    const worker = async (queue: typeof photos) => {
      for (let p = queue.shift(); p; p = queue.shift()) {
        const img = await fetch(`/crm/inzeraty/web-foto/?${new URLSearchParams({ cesta: p.path })}`).catch(() => null);
        const error = img?.ok ? await uploadPhoto(id, await img.blob(), p.i + 1) : 'x';
        if (error) lost += 1;
      }
    };
    await worker(photos.splice(0, 1));
    await Promise.all([worker(photos), worker(photos), worker(photos)]);
    return { saved: true, problem: lost > 0 ? `chýbajú fotky (${lost}), doplňte ich v inzeráte` : null };
  }

  async function run() {
    setRunning(true);
    setProblems([]);
    setState('Čítam ponuku z realitynb.sk…');
    const bad: string[] = [];
    let saved = 0;
    try {
      const res = await fetch(URL_IMPORT);
      const body = (await res.json()) as { items?: OfferItem[]; error?: string };
      if (!res.ok || !body.items) throw new Error(body.error);
      for (const [i, item] of body.items.entries()) {
        setState(`Načítavam ${i + 1} z ${body.items.length}: ${item.title}`);
        const r = await one(item).catch(() => ({ saved: false, problem: 'nenačítané, skontrolujte pripojenie' }));
        if (r.saved) saved += 1;
        if (r.problem) bad.push(`${item.title}: ${r.problem}`);
      }
      setState(body.items.length === 0 ? 'Všetko z webu už v Rozii je.' : `Hotovo, načítaných ${saved} z ${body.items.length}. Priraďte im maklérov.`);
    } catch (e) {
      setState((e instanceof Error && e.message) || 'Načítanie sa nepodarilo. Skúste to znova.');
    }
    setProblems(bad);
    setRunning(false);
    router.refresh();
  }

  return (
    <section aria-labelledby="nacitat" className="mb-6 rounded-2xl border border-subtle bg-white p-4 shadow-card">
      <h2 id="nacitat" className="text-lg font-semibold">Ponuka z realitynb.sk</h2>
      <p className="mt-1 text-muted">Načíta aktívne a rezervované ponuky z vášho webu aj s fotkami. Trvá to niekoľko minút, stránku nechajte otvorenú. Inzeráty, ktoré už v Rozii sú, sa neprepíšu.</p>
      <Button type="button" variant="secondary" className="mt-3" disabled={running} onClick={() => void run()}><DownloadCloud aria-hidden className="size-5" /> {running ? 'Načítavam…' : 'Načítať ponuku'}</Button>
      {state && <p role="status" className="mt-3 rounded-xl bg-info-bg p-3 text-info">{state}</p>}
      {problems.length > 0 && <ul className="mt-2 list-disc pl-5 text-base text-danger">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
    </section>
  );
}
