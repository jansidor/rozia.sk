import { FileDown } from 'lucide-react';
import { inputStyles } from '@/components/ui/field';

const radio = 'flex min-h-11 cursor-pointer items-center gap-3 rounded-xl bg-white px-3 ring-1 ring-subtle has-[:checked]:ring-2 has-[:checked]:ring-green-950';

/** Prvý krok obchodu: stiahnutie zmluvy o sprostredkovaní vyplnenej z náboru (Word zo šablóny v knižnici). */
export function ContractForm({ id, transaction, today }: { id: string; transaction: string; today: string }) {
  const rent = transaction === 'prenajom';
  return (
    <details className="mt-5 rounded-2xl bg-white p-4 ring-1 ring-subtle" open>
      <summary className="flex min-h-11 cursor-pointer items-center gap-2 font-semibold">
        <FileDown aria-hidden className="size-5 text-green-700" /> Zmluva o sprostredkovaní {rent ? 'prenájmu' : 'predaja'} (Word)
      </summary>
      <form method="get" action={`/crm/nabory/${id}/zmluva/`} className="mt-3 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <fieldset>
            <legend className="mb-1.5 text-base font-medium">Druh zmluvy</legend>
            <div className="space-y-2">
              <label className={radio}><input type="radio" name="druh" value="exkluzivna" defaultChecked className="size-5 accent-green-950" /> Exkluzívna (výhradná)</label>
              <label className={radio}><input type="radio" name="druh" value="neexkluzivna" className="size-5 accent-green-950" /> Neexkluzívna</label>
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-1.5 text-base font-medium">Kde sa podpisuje</legend>
            <div className="space-y-2">
              <label className={radio}><input type="radio" name="miesto" value="mimo-priestorov" defaultChecked className="size-5 accent-green-950" /> Mimo kancelárie (u klienta)</label>
              <label className={radio}><input type="radio" name="miesto" value="v-priestoroch" className="size-5 accent-green-950" /> V kancelárii</label>
            </div>
          </fieldset>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor={`zm-do-${id}`} className="mb-1.5 block text-base font-medium">Platnosť do <span className="font-normal text-muted">(nepovinné)</span></label>
            <input id={`zm-do-${id}`} type="date" name="platnost" min={today} className={inputStyles} />
          </div>
          <div>
            <label htmlFor={`zm-v-${id}`} className="mb-1.5 block text-base font-medium">Podpis v <span className="font-normal text-muted">(6. pád)</span></label>
            <input id={`zm-v-${id}`} name="podpis_v" maxLength={60} placeholder="Ružomberku" className={inputStyles} />
          </div>
          <div>
            <label htmlFor={`zm-dna-${id}`} className="mb-1.5 block text-base font-medium">Dňa</label>
            <input id={`zm-dna-${id}`} type="date" name="podpis_dna" defaultValue={today} className={inputStyles} />
          </div>
        </div>
        <p className="text-muted">
          Doplní sa záujemca (meno, adresa, telefón, e-mail), opis nehnuteľnosti z LV, {rent ? 'nájomné' : 'cena a provízia v %'}, platnosť a podpis.
          Dátum narodenia a spoluvlastníci sa doplnia, ak sú uložené v nábore (rodné číslo nikdy); čo chýba, ostane bodkované. Pred podpisom zmluvu prečítajte.
        </p>
        <button type="submit" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-green-950 px-5 font-semibold text-white hover:bg-green-900">
          <FileDown aria-hidden className="size-5" /> Stiahnuť zmluvu
        </button>
      </form>
    </details>
  );
}
