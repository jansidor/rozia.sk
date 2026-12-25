/**
 * Generátor zmlúv: zoznam dokumentov, ktoré Rozia vie vyplniť z náboru,.
 */
import type { PropertyKind } from './reservation';
import { isLeaseKind } from './lease';

export type GenGroup = 'sprostredkovanie' | 'rezervacia' | 'zmluva' | 'ostatne' | 'odovzdanie';
export interface GenDoc { id: string; title: string; group: GenGroup }

export const GEN_GROUPS: Record<GenGroup, string> = {
  sprostredkovanie: 'Sprostredkovanie',
  rezervacia: 'Rezervácia',
  zmluva: 'Zmluva o prevode alebo nájme',
  ostatne: 'Ďalší dokument',
  odovzdanie: 'Odovzdanie',
};

/** Dokumenty dostupné pre nábor podľa transakcie a typu nehnuteľnosti. */
export function generatorDocs(transaction: string, kind: PropertyKind | null): GenDoc[] {
  const out: GenDoc[] = [{ id: 'zmluva', title: transaction === 'prenajom' ? 'Zmluva o sprostredkovaní prenájmu' : 'Zmluva o sprostredkovaní predaja', group: 'sprostredkovanie' }];
  if (transaction === 'predaj') {
    if (kind) {
      out.push({ id: 'rezervacia', title: 'Dohoda o rezervácii nehnuteľnosti (expres alebo trojdohoda)', group: 'rezervacia' });
      out.push({ id: 'kupna', title: 'Kúpna zmluva', group: 'zmluva' });
    }
    out.push({ id: 'plnomocenstvo-energie', title: 'Plnomocenstvo na prehlásenie energií a služieb', group: 'ostatne' });
    out.push({ id: 'plnomocenstvo-prevod', title: 'Plnomocenstvo na prevod nehnuteľnosti', group: 'ostatne' });
    out.push({ id: 'obhliadka', title: 'Záznam o vykonanej obhliadke', group: 'ostatne' });
    if (kind === 'pozemok') out.push({ id: 'upi', title: 'Žiadosť o územnoplánovaciu informáciu', group: 'ostatne' });
    if (kind) out.push({ id: 'protokol', title: 'Preberací protokol', group: 'odovzdanie' });
  } else if (transaction === 'prenajom') {
    if (isLeaseKind(kind)) out.push({ id: 'najom', title: 'Nájomná zmluva', group: 'zmluva' });
  }
  return out;
}

/** Súhrn z kontroly: koľko údajov Rozia doplnila a čo ostáva ručne (pre kartu dokumentu). */
export function readinessText(filled: string[], manual: string[]): string {
  return manual.length ? `Rozia doplní ${filled.length} údajov. Chýba ${manual.length}: ${manual.slice(0, 3).join(', ')}${manual.length > 3 ? ` a ďalších ${manual.length - 3}` : ''}.` : `Rozia doplní všetky údaje (${filled.length}).`;
}
