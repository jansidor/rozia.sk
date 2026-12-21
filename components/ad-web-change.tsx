import { resolveWebChange } from '@/app/crm/listing-actions';
import { Button } from '@/components/ui/button';
import { webDiff, type Ad } from '@/lib/crm/ads';

/** Rozdiel medzi Roziou a webom z dennej kontroly. Bez rozdielu (maklér ho už upravil) sa nezobrazí. */
export function AdWebChange({ ad, canEdit }: { ad: Ad; canEdit: boolean }) {
  const diff = webDiff(ad);
  if (diff.length === 0) return null;
  return (
    <section aria-labelledby="zmena-web" className="mb-6 rounded-2xl border border-warning bg-warning-bg p-4 text-warning">
      <h2 id="zmena-web" className="text-lg font-semibold">Na webe je zmena</h2>
      <ul className="mt-2">
        {diff.map((d) => <li key={d.label}>{d.label}: v Rozii <strong>{d.crm}</strong>, na webe <strong>{d.web}</strong></li>)}
      </ul>
      {canEdit ? (
        <form action={resolveWebChange} className="mt-3 flex flex-wrap gap-3">
          <input type="hidden" name="id" value={ad.id} />
          <Button type="submit" name="take" value="1" size="sm">Prevziať z webu</Button>
          <Button type="submit" name="take" value="0" size="sm" variant="secondary">Ponechať údaje v Rozii</Button>
        </form>
      ) : <p className="mt-2">Rozhodne o nej maklér inzerátu alebo admin.</p>}
    </section>
  );
}
