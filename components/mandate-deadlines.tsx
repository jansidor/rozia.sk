import { Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { inputStyles } from '@/components/ui/field';
import { deleteDeadline, saveDeadline } from '@/app/crm/actions';
import { DEADLINE_KINDS, deadlineTitle, type DeadlineRow } from '@/lib/crm/deadlines';
import { dueLabel } from '@/lib/crm/tasks';

/** Termíny náboru (rezervácia, zmluva o sprostredkovaní, kúpna zmluva, iné). Ukazujú sa aj v Kalendári. */
export function MandateDeadlines({ mandateId, deadlines, today, canEdit }: { mandateId: string; deadlines: DeadlineRow[]; today: string; canEdit: boolean }) {
  if (deadlines.length === 0 && !canEdit) return null;
  return (
    <section className="mb-6 rounded-2xl border border-subtle bg-white p-4 shadow-card" aria-labelledby="terminy">
      <h2 id="terminy" className="text-lg font-semibold">Termíny a lehoty</h2>
      <p className="mt-1 text-muted">Lehota z rezervačnej dohody a koniec platnosti zmluvy o sprostredkovaní sa sem zapíšu sami pri vygenerovaní dokumentu. Všetky termíny uvidíte v Kalendári.</p>
      {deadlines.length > 0 && (
        <ul className="mt-3 space-y-2">
          {deadlines.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface px-3 py-2">
              <span><span className={'font-medium ' + (d.due_date < today ? 'text-danger' : '')}>{dueLabel(d.due_date, today)}</span> · {deadlineTitle(d, null)}</span>
              {canEdit && (
                <form action={deleteDeadline}>
                  <input type="hidden" name="id" value={mandateId} /><input type="hidden" name="deadline" value={d.id} />
                  <button type="submit" aria-label={`Zmazať termín: ${deadlineTitle(d, null)}`} className="grid size-11 place-items-center rounded-full text-muted hover:bg-white hover:text-danger"><Trash2 aria-hidden className="size-5" /></button>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <form action={saveDeadline} className="mt-3 grid gap-3 sm:grid-cols-[1fr_11rem_1fr_auto]">
          <input type="hidden" name="id" value={mandateId} />
          <label className="block"><span className="mb-1 block text-base font-medium">Druh</span>
            <select name="kind" defaultValue="rezervacia" className={inputStyles}>{DEADLINE_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}</select></label>
          <label className="block"><span className="mb-1 block text-base font-medium">Dátum</span>
            <input name="date" type="date" className={inputStyles} /></label>
          <label className="block"><span className="mb-1 block text-base font-medium">Popis <span className="font-normal text-muted">(nepovinný)</span></span>
            <input name="label" maxLength={100} className={inputStyles} /></label>
          <div className="flex items-end"><Button type="submit" variant="secondary">Uložiť termín</Button></div>
        </form>
      )}
    </section>
  );
}
