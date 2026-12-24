/**
 * Generátor zmlúv: zoznam dokumentov, ktoré Rozia vie vyplniť z náboru, a spoločné pravidlá (označenie návrhu).
 * Dokumenty zo šablón knižnice (zmluva o sprostredkovaní, rezervácia, protokol) sú schválené šablóny firmy.
 * Dokumenty s textom v kóde (kúpna, nájomná zmluva, plnomocenstvá, obhliadka, ÚPI) sú NÁVRH, kým ich neschváli právnik.
 */
import type { Block } from './purchase';
import type { PropertyKind } from './reservation';
import { isLeaseKind } from './lease';

export const DRAFT_NOTICE = 'NÁVRH – text zatiaľ neschválil právnik. Pred podpisom ho nechajte skontrolovať.';

/** Pred text dokumentu pridá viditeľné označenie návrhu (nepridá ho druhýkrát). */
export function withDraftNotice(blocks: Block[]): Block[] {
  return blocks[0]?.text === DRAFT_NOTICE ? blocks : [{ t: 'sub', text: DRAFT_NOTICE }, ...blocks];
}

export type GenGroup = 'sprostredkovanie' | 'rezervacia' | 'zmluva' | 'ostatne' | 'odovzdanie';
export interface GenDoc { id: string; title: string; group: GenGroup; draft: boolean }

export const GEN_GROUPS: Record<GenGroup, string> = {
  sprostredkovanie: 'Sprostredkovanie',
  rezervacia: 'Rezervácia',
  zmluva: 'Zmluva o prevode alebo nájme',
  ostatne: 'Ďalší dokument',
  odovzdanie: 'Odovzdanie',
};

/** Dokumenty dostupné pre nábor podľa transakcie a typu nehnuteľnosti. */
export function generatorDocs(transaction: string, kind: PropertyKind | null): GenDoc[] {
  const out: GenDoc[] = [{ id: 'zmluva', title: transaction === 'prenajom' ? 'Zmluva o sprostredkovaní prenájmu' : 'Zmluva o sprostredkovaní predaja', group: 'sprostredkovanie', draft: false }];
  if (transaction === 'predaj') {
    if (kind) {
      out.push({ id: 'rezervacia', title: 'Dohoda o rezervácii nehnuteľnosti (expres alebo trojdohoda)', group: 'rezervacia', draft: false });
      out.push({ id: 'kupna', title: 'Kúpna zmluva', group: 'zmluva', draft: true });
    }
    out.push({ id: 'plnomocenstvo-energie', title: 'Plnomocenstvo na prehlásenie energií a služieb', group: 'ostatne', draft: true });
    out.push({ id: 'plnomocenstvo-prevod', title: 'Plnomocenstvo na prevod nehnuteľnosti', group: 'ostatne', draft: true });
    out.push({ id: 'obhliadka', title: 'Záznam o vykonanej obhliadke', group: 'ostatne', draft: true });
    if (kind === 'pozemok') out.push({ id: 'upi', title: 'Žiadosť o územnoplánovaciu informáciu', group: 'ostatne', draft: true });
    if (kind) out.push({ id: 'protokol', title: 'Preberací protokol', group: 'odovzdanie', draft: false });
  } else if (transaction === 'prenajom') {
    if (isLeaseKind(kind)) out.push({ id: 'najom', title: 'Nájomná zmluva', group: 'zmluva', draft: true });
  }
  return out;
}

/** Súhrn z kontroly: koľko údajov Rozia doplnila a čo ostáva ručne (pre kartu dokumentu). */
export function readinessText(filled: string[], manual: string[]): string {
  return manual.length ? `Rozia doplní ${filled.length} údajov. Chýba ${manual.length}: ${manual.slice(0, 3).join(', ')}${manual.length > 3 ? ` a ďalších ${manual.length - 3}` : ''}.` : `Rozia doplní všetky údaje (${filled.length}).`;
}
