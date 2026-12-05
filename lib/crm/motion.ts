/**
 * Nastavenia React <ViewTransition> pre CRM (smer B „Plynulý“). Animácie sú v app/crm/motion.css podľa tried
 * (crm-morph, nav-forward, nav-back, step-forward, step-back, crm-filter-*). Typ prechodu nesie odkaz (Link transitionTypes);
 * bez typu (obnova, akcia formulára, tlačidlo Späť v prehliadači) sa nehýbe nič okrem default hodnôt nižšie.
 */

/** Celá stránka: dopredu (do detailu) odíde doľava, späť doprava. */
export const NAV_SLIDE = {
  enter: { 'nav-forward': 'nav-forward', 'nav-back': 'nav-back', default: 'none' },
  exit: { 'nav-forward': 'nav-forward', 'nav-back': 'nav-back', default: 'none' },
  default: 'none',
} as const;

/** Karta kroku obchodu. Bez typu (Ďalší krok cez formulár) vojde nová karta ako pri kroku dopredu. */
export const STEP_SLIDE = {
  enter: { 'step-back': 'step-back', 'step-forward': 'step-forward', default: 'step-forward' },
  exit: { 'step-back': 'step-back', 'step-forward': 'step-forward', default: 'step-forward' },
  default: 'none',
} as const;

/** Karta v zozname nehnuteľností pri zmene filtra: ostávajúce sa presunú, ostatné vojdú alebo zmiznú. */
export const FILTER_ITEM = {
  enter: { 'crm-filter': 'crm-filter-in', default: 'none' },
  exit: { 'crm-filter': 'crm-filter-out', default: 'none' },
  update: { 'crm-filter': 'crm-filter-move', default: 'none' },
  default: 'none',
} as const;

/** Smer pri prepnutí na krok `to`, keď je zobrazený krok `from`. */
export function stepTypes(to: number, from: number): string[] {
  if (to === from) return [];
  return [to > from ? 'step-forward' : 'step-back'];
}
