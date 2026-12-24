import { CircleAlert, CircleCheck, TriangleAlert } from 'lucide-react';
import { worstLevel, type CheckItem, type CheckLevel } from '@/lib/crm/precheck';

const BOX: Record<CheckLevel, string> = { chyba: 'border-danger bg-danger-bg', pozor: 'border-warning bg-warning-bg', ok: 'border-success bg-green-50' };
const TITLE: Record<CheckLevel, string> = {
  chyba: 'V zmluve niečo chýba. Pred podpisom to doplňte.',
  pozor: 'Pred podpisom si prečítajte upozornenia.',
  ok: 'Všetko potrebné je doplnené.',
};

/** Kontrola pred podpisom na karte náboru: len upozorňuje, sťahovanie dokumentov neblokuje. */
export function PreSignCheck({ items }: { items: CheckItem[] }) {
  const level = worstLevel(items);
  return (
    <section aria-labelledby="kontrola-podpis" className={`mb-6 rounded-2xl border-2 p-4 ${BOX[level]}`}>
      <h2 id="kontrola-podpis" className="text-lg font-semibold">Kontrola pred podpisom</h2>
      <p className="text-base font-medium">{TITLE[level]}</p>
      <ul className="mt-3 space-y-2">
        {items.map((it, k) => (
          <li key={k} className="flex items-start gap-2 text-base">
            {it.level === 'chyba' ? <CircleAlert aria-label="Chýba" className="mt-0.5 size-5 shrink-0 text-danger" />
              : it.level === 'pozor' ? <TriangleAlert aria-label="Pozor" className="mt-0.5 size-5 shrink-0 text-warning" />
              : <CircleCheck aria-label="V poriadku" className="mt-0.5 size-5 shrink-0 text-success" />}
            <span>{it.text}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-base text-muted">Kontrola upozorňuje, dokument sa dá stiahnuť aj tak.</p>
    </section>
  );
}
