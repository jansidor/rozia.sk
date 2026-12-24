import { FileDown } from 'lucide-react';
import { inputStyles } from '@/components/ui/field';

const radio = 'flex min-h-11 cursor-pointer items-center gap-3 rounded-xl bg-white px-3 ring-1 ring-subtle has-[:checked]:ring-2 has-[:checked]:ring-green-950';
const submit = 'inline-flex min-h-11 items-center gap-2 rounded-xl bg-green-950 px-5 font-semibold text-white hover:bg-green-900';

function SignFields({ id, today }: { id: string; today: string }) {
  return (
    <>
      <div>
        <label htmlFor={`dk-v-${id}`} className="mb-1.5 block text-base font-medium">Podpis v <span className="font-normal text-muted">(6. pád)</span></label>
        <input id={`dk-v-${id}`} name="podpis_v" maxLength={60} placeholder="Ružomberku" className={inputStyles} />
      </div>
      <div>
        <label htmlFor={`dk-dna-${id}`} className="mb-1.5 block text-base font-medium">Dňa</label>
        <input id={`dk-dna-${id}`} type="date" name="podpis_dna" defaultValue={today} className={inputStyles} />
      </div>
    </>
  );
}

/** 2. krok obchodu: rezervačná dohoda (expres alebo trojdohoda) vyplnená z náboru a LV (Word zo šablóny v knižnici). */
export function ReservationForm({ id, today }: { id: string; today: string }) {
  return (
    <details className="mt-5 rounded-2xl bg-white p-4 ring-1 ring-subtle" open>
      <summary className="flex min-h-11 cursor-pointer items-center gap-2 font-semibold">
        <FileDown aria-hidden className="size-5 text-green-700" /> Dohoda o rezervácii nehnuteľnosti (Word)
      </summary>
      <form method="get" action={`/crm/nabory/${id}/rezervacia/`} className="mt-3 space-y-4">
        <fieldset>
          <legend className="mb-1.5 text-base font-medium">Druh dohody</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className={radio}><input type="radio" name="druh" value="express" defaultChecked className="size-5 accent-green-950" /> Expres dohoda (dvojstranná + sprostredkovateľ)</label>
            <label className={radio}><input type="radio" name="druh" value="trojdohoda" className="size-5 accent-green-950" /> Trojdohoda (úschova zálohy, splátky ceny)</label>
          </div>
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor={`rz-zal-${id}`} className="mb-1.5 block text-base font-medium">Záloha (EUR) <span className="font-normal text-muted">(nepovinné)</span></label>
            <input id={`rz-zal-${id}`} name="zaloha" inputMode="decimal" placeholder="3000" className={inputStyles} />
          </div>
          <div>
            <label htmlFor={`rz-do-${id}`} className="mb-1.5 block text-base font-medium">Kúpna zmluva najneskôr do <span className="font-normal text-muted">(nepovinné)</span></label>
            <input id={`rz-do-${id}`} type="date" name="termin" min={today} className={inputStyles} />
          </div>
          <SignFields id={`rz-${id}`} today={today} />
        </div>
        <p className="text-muted">
          Z náboru a LV sa doplní predávajúci (meno, adresa, kontakt), sprostredkovateľ, nehnuteľnosť (LV, katastrálne územie, parcely, súpisné číslo, byt, podiel),
          cena, záloha a podpis. Kupujúci, rodné čísla a stav ostanú prázdne; dátum narodenia a spoluvlastníci sa doplnia, ak sú uložené v nábore. Pred podpisom dohodu prečítajte.
        </p>
        <button type="submit" className={submit}><FileDown aria-hidden className="size-5" /> Stiahnuť dohodu</button>
      </form>
    </details>
  );
}

/** 6. krok obchodu: preberací protokol po predaji (Word), predávajúci a určenie nehnuteľnosti z náboru a LV. */
export function HandoverForm({ id, today }: { id: string; today: string }) {
  return (
    <details className="mt-5 rounded-2xl bg-white p-4 ring-1 ring-subtle" open>
      <summary className="flex min-h-11 cursor-pointer items-center gap-2 font-semibold">
        <FileDown aria-hidden className="size-5 text-green-700" /> Preberací protokol (Word)
      </summary>
      <form method="get" action={`/crm/nabory/${id}/protokol/`} className="mt-3 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2"><SignFields id={`pp-${id}`} today={today} /></div>
        <p className="text-muted">Doplní sa predávajúci a určenie nehnuteľnosti z LV. Kupujúceho, stavy meračov a kľúče vyplníte pri odovzdaní.</p>
        <button type="submit" className={submit}><FileDown aria-hidden className="size-5" /> Stiahnuť protokol</button>
      </form>
    </details>
  );
}

/** 4. krok obchodu: kúpna zmluva (Word) vyplnená z náboru, LV, vlastníkov a pracovného listu. Text je návrh na kontrolu právnikom. */
export function PurchaseForm({ id, today, price }: { id: string; today: string; price: number | null }) {
  return (
    <details className="mt-5 rounded-2xl bg-white p-4 ring-1 ring-subtle" open>
      <summary className="flex min-h-11 cursor-pointer items-center gap-2 font-semibold">
        <FileDown aria-hidden className="size-5 text-green-700" /> Kúpna zmluva (Word)
      </summary>
      <form method="get" action={`/crm/nabory/${id}/kupna-zmluva/`} className="mt-3 space-y-4">
        <fieldset>
          <legend className="mb-1.5 text-base font-medium">Úhrada zvyšku kúpnej ceny</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            <label className={radio}><input type="radio" name="uhrada" value="uschova" defaultChecked className="size-5 accent-green-950" /> Do úschovy (advokát, notár, banka)</label>
            <label className={radio}><input type="radio" name="uhrada" value="ucet" className="size-5 accent-green-950" /> Priamo na účet predávajúceho</label>
            <label className={radio}><input type="radio" name="uhrada" value="uver" className="size-5 accent-green-950" /> Z úveru (hypotéka, záložné právo banky)</label>
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-1.5 text-base font-medium">Správny poplatok za návrh na vklad</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            <label className={radio}><input type="radio" name="poplatok" value="kupujuci" defaultChecked className="size-5 accent-green-950" /> Kupujúci</label>
            <label className={radio}><input type="radio" name="poplatok" value="predavajuci" className="size-5 accent-green-950" /> Predávajúci</label>
            <label className={radio}><input type="radio" name="poplatok" value="polovica" className="size-5 accent-green-950" /> Rovným dielom</label>
          </div>
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor={`kz-cena-${id}`} className="mb-1.5 block text-base font-medium">Kúpna cena (EUR)</label>
            <input id={`kz-cena-${id}`} name="cena" inputMode="decimal" defaultValue={price == null ? '' : String(price)} className={inputStyles} />
          </div>
          <div>
            <label htmlFor={`kz-zal-${id}`} className="mb-1.5 block text-base font-medium">Záloha z rezervácie (EUR) <span className="font-normal text-muted">(nepovinné)</span></label>
            <input id={`kz-zal-${id}`} name="zaloha" inputMode="decimal" placeholder="3000" className={inputStyles} />
          </div>
          <div>
            <label htmlFor={`kz-do-${id}`} className="mb-1.5 block text-base font-medium">Termín podpisu <span className="font-normal text-muted">(nepovinné, ide do Termínov)</span></label>
            <input id={`kz-do-${id}`} type="date" name="termin_kupna" min={today} className={inputStyles} />
          </div>
          <SignFields id={`kz-${id}`} today={today} />
        </div>
        <p className="text-muted">
          Z náboru a LV sa doplní predávajúci (meno, adresa, kontakt, dátum narodenia), spoluvlastníci a podiely, nehnuteľnosť (LV, katastrálne územie, parcely, súpisné číslo, byt, podiel na spoločných častiach),
          cena slovom, záloha, zvyšok ceny, sprostredkovateľ a podpis. Výmera bytu sa berie z karty náboru alebo pracovného listu (LV ju neobsahuje), pred podpisom ju overte. Kupujúci, rodné čísla, ťarchy, IBAN, úschovník, lehoty a notár ostanú bodkované. Text je návrh, pred podpisom ho musí skontrolovať právnik.
        </p>
        <button type="submit" className={submit}><FileDown aria-hidden className="size-5" /> Stiahnuť zmluvu</button>
      </form>
    </details>
  );
}

/** Ďalšie dokumenty k predaju (Word) vyplnené z náboru a LV: plnomocenstvá, záznam o obhliadke, žiadosť o ÚPI. Text je návrh na kontrolu právnikom. */
export function ExtraDocsForm({ id, today }: { id: string; today: string }) {
  const docs: [string, string][] = [
    ['plnomocenstvo-energie', 'Plnomocenstvo na prehlásenie energií a služieb (po predaji)'],
    ['plnomocenstvo-prevod', 'Plnomocenstvo na prevod nehnuteľnosti'],
    ['obhliadka', 'Záznam o vykonanej obhliadke'],
    ['upi', 'Žiadosť o územnoplánovaciu informáciu (pozemok)'],
  ];
  return (
    <details className="mt-5 rounded-2xl bg-white p-4 ring-1 ring-subtle">
      <summary className="flex min-h-11 cursor-pointer items-center gap-2 font-semibold">
        <FileDown aria-hidden className="size-5 text-green-700" /> Ďalšie dokumenty z LV (Word)
      </summary>
      <form method="get" action={`/crm/nabory/${id}/dalsie-dokumenty/`} className="mt-3 space-y-4">
        <fieldset>
          <legend className="mb-1.5 text-base font-medium">Dokument</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {docs.map(([v, label], i) => (
              <label key={v} className={radio}><input type="radio" name="dok" value={v} defaultChecked={i === 0} className="size-5 accent-green-950" /> {label}</label>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2"><SignFields id={`ed-${id}`} today={today} /></div>
        <p className="text-muted">Doplní sa predávajúci, nehnuteľnosť z LV (okres, obec, k. ú., LV, byt, parcely) a sprostredkovateľ. Splnomocnenec, záujemca, rodné čísla a doklady ostanú bodkované. Text je návrh, pred použitím ho má skontrolovať právnik.</p>
        <button type="submit" className={submit}><FileDown aria-hidden className="size-5" /> Stiahnuť dokument</button>
      </form>
    </details>
  );
}

/** Prenájom: nájomná zmluva (Word) vyplnená z náboru, LV a pracovného listu. Text je návrh na kontrolu právnikom. */
export function LeaseForm({ id, today, rent }: { id: string; today: string; rent: number | null }) {
  return (
    <details className="mt-5 rounded-2xl bg-white p-4 ring-1 ring-subtle" open>
      <summary className="flex min-h-11 cursor-pointer items-center gap-2 font-semibold">
        <FileDown aria-hidden className="size-5 text-green-700" /> Nájomná zmluva (Word)
      </summary>
      <form method="get" action={`/crm/nabory/${id}/najomna-zmluva/`} className="mt-3 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label htmlFor={`nz-n-${id}`} className="mb-1.5 block text-base font-medium">Mesačné nájomné (EUR)</label>
            <input id={`nz-n-${id}`} name="najomne" inputMode="decimal" defaultValue={rent == null ? '' : String(rent)} className={inputStyles} />
          </div>
          <div>
            <label htmlFor={`nz-s-${id}`} className="mb-1.5 block text-base font-medium">Preddavok na služby (EUR) <span className="font-normal text-muted">(nepovinné)</span></label>
            <input id={`nz-s-${id}`} name="sluzby" inputMode="decimal" className={inputStyles} />
          </div>
          <div>
            <label htmlFor={`nz-z-${id}`} className="mb-1.5 block text-base font-medium">Zábezpeka (EUR) <span className="font-normal text-muted">(nepovinné)</span></label>
            <input id={`nz-z-${id}`} name="zabezpeka" inputMode="decimal" className={inputStyles} />
          </div>
          <div>
            <label htmlFor={`nz-od-${id}`} className="mb-1.5 block text-base font-medium">Nájom od</label>
            <input id={`nz-od-${id}`} type="date" name="od" className={inputStyles} />
          </div>
          <div>
            <label htmlFor={`nz-do-${id}`} className="mb-1.5 block text-base font-medium">Nájom do <span className="font-normal text-muted">(prázdne = na neurčitý čas)</span></label>
            <input id={`nz-do-${id}`} type="date" name="do" className={inputStyles} />
          </div>
          <SignFields id={`nz-${id}`} today={today} />
        </div>
        <p className="text-muted">
          Z náboru a LV sa doplní prenajímateľ (aj spoluvlastníci), predmet nájmu, výmera, nájomné, zábezpeka, doba nájmu a podpis. Nájomca, rodné čísla, IBAN, splatnosť a výpovedná doba ostanú bodkované. Text je návrh, pred podpisom ho musí skontrolovať právnik.
        </p>
        <button type="submit" className={submit}><FileDown aria-hidden className="size-5" /> Stiahnuť zmluvu</button>
      </form>
    </details>
  );
}
