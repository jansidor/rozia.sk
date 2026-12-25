/**
 * Firma alebo SZČO ako strana zmluvy: obchodné meno, IČO, sídlo / miesto podnikania, zápis v registri a zastúpenie.
 * Polia formulára majú tvar `<strana>_company`, `_ico`, `_seat`, `_register`, `_rep` (strana: seller1, buyer, buyer2, tenant…).
 * Vyplnené obchodné meno znamená, že strana je firma: údaje o fyzickej osobe (dátum narodenia, rodné číslo, rodinný stav…) sa nepoužijú.
 */
export type FormGet = (key: string) => string | null | undefined;

const val = (F: FormGet, k: string): string | null => (F(k) ?? '').trim() || null;

export const isCompany = (F: FormGet, prefix: string): boolean => !!val(F, `${prefix}_company`);

/**
 * Opis strany jednou vetou: „ABC s.r.o., IČO: 12345678, sídlo / miesto podnikania: …, zápis v registri: …, v zastúpení: …“.
 * Funkcia `v` (ak je daná) eviduje chýbajúce povinné údaje a vloží bodky; bez nej sa chýbajúce časti vynechajú.
 * Zastúpenie je voliteľné (SZČO ho nemá). Vráti null, ak strana nie je firma.
 */
export function companyLine(F: FormGet, prefix: string, v?: (label: string, value: string | null, dots?: string) => string): string | null {
  const name = val(F, `${prefix}_company`);
  if (!name) return null;
  const part = (label: string, key: string, text: string): string | null => {
    const x = val(F, `${prefix}_${key}`);
    if (v) return `${text}${v(label, x)}`;
    return x ? `${text}${x}` : null;
  };
  const rep = val(F, `${prefix}_rep`);
  return [
    name,
    part(`${name}: IČO`, 'ico', 'IČO: '),
    part(`${name}: sídlo`, 'seat', 'sídlo / miesto podnikania: '),
    part(`${name}: zápis v registri`, 'register', 'zápis v registri: '),
    rep ? `v zastúpení: ${rep}` : null,
  ].filter(Boolean).join(', ');
}
