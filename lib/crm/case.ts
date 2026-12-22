/** Obchodný prípad nehnuteľnosti: číslo, spolupráca, tipérstvo a prepočet odmeny (údaje z migrácie 0056). Čisté funkcie, aby sa dali testovať. */

/** Číslo prípadu ako v zozname (R0157). */
export const caseLabel = (n: number | null | undefined): string => (n == null ? '–' : `R${String(Math.max(0, Math.trunc(n))).padStart(4, '0')}`);

/**
 * Brutto odmena po prepočte: provízia × podiel spolupráce (kolega z inej realitky si berie zvyšok) mínus tipérstvo.
 * Bez spolupráce a tipérstva je rovná brutto odmene. Zaokrúhlené na centy.
 */
export function grossAfterRecalc(gross: number | null, cooperation: boolean, sharePct: number, tip: boolean, tipPct: number): number | null {
  if (gross == null) return null;
  const afterShare = cooperation ? gross * (sharePct / 100) : gross;
  const afterTip = tip ? afterShare * (1 - tipPct / 100) : afterShare;
  return Math.round(afterTip * 100) / 100;
}

const num = (raw: string): number | null | undefined => {
  const v = raw.trim().replace(/\s/g, '').replace(',', '.');
  if (!v) return null;
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(v)) return undefined;
  return Number(v);
};

export type CaseForm = { ok: true; cooperation: boolean; share: number; tip: boolean; tipPct: number } | { ok: false; error: string };

/** Hodnoty z formulára Obchodný prípad. Prepínač je zapnutý, keď príde „1“. */
export function parseCaseForm(f: { cooperation: string; share: string; tip: string; tip_pct: string }): CaseForm {
  const cooperation = f.cooperation === '1';
  const tip = f.tip === '1';
  const share = num(f.share);
  const tipPct = num(f.tip_pct);
  if (share === undefined || tipPct === undefined) return { ok: false, error: 'Podiel a tipérstvo zadajte ako percentá (číslo od 0 do 100).' };
  if (cooperation && (share === null || share <= 0 || share > 100)) return { ok: false, error: 'Podiel spolupráce musí byť viac ako 0 a najviac 100 %.' };
  if (tip && (tipPct === null || tipPct > 100)) return { ok: false, error: 'Tipérstvo musí byť od 0 do 100 %.' };
  return { ok: true, cooperation, share: cooperation ? (share ?? 100) : 100, tip, tipPct: tip ? (tipPct ?? 0) : 0 };
}
