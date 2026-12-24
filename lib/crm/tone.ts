/**
 * Farebné tóny CRM (podľa starého CRM, ktoré mal viac farieb než jednu): modrá ostáva značkou,
 * ostatné farby odlišujú stavy, ikony a karty. Dvojice text/pozadie spĺňajú 4,5:1 (scripts/check-contrast.mjs).
 * Triedy sú zapísané celé, aby ich Tailwind našiel.
 */
export type Tone = 'blue' | 'emerald' | 'amber' | 'rose' | 'violet' | 'teal' | 'sky' | 'orange' | 'slate';

interface ToneClasses {
  /** odznak: pozadie, text, obrys */
  badge: string;
  /** ikona na svetlom podklade (karty) */
  icon: string;
  /** zafarbený štvorček pod ikonou */
  tile: string;
  /** farebný pásik na hrane karty */
  bar: string;
  /** ikona na tmavo modrom bočnom paneli */
  onDark: string;
  /** farebný štvorček s bielou ikonou (menu) */
  chip: string;
}

export const TONE: Record<Tone, ToneClasses> = {
  blue: { badge: 'bg-info-bg text-info ring-info/30', icon: 'text-green-700', tile: 'bg-green-50 text-green-700', bar: 'bg-green-700', onDark: 'text-green-400', chip: 'bg-gradient-to-br from-[#4f6bff] to-[#3347b8]' },
  emerald: { badge: 'bg-[#e3f6ea] text-[#14532d] ring-[#14532d]/30', icon: 'text-[#15803d]', tile: 'bg-[#e3f6ea] text-[#15803d]', bar: 'bg-[#16a34a]', onDark: 'text-[#6ee7b7]', chip: 'bg-gradient-to-br from-[#16a34a] to-[#15803d]' },
  amber: { badge: 'bg-[#fff3cf] text-[#7a3e00] ring-[#7a3e00]/30', icon: 'text-[#b45309]', tile: 'bg-[#fff3cf] text-[#b45309]', bar: 'bg-[#f59e0b]', onDark: 'text-[#fcd34d]', chip: 'bg-gradient-to-br from-[#d97706] to-[#b45309]' },
  rose: { badge: 'bg-[#ffe6ec] text-[#9f1239] ring-[#9f1239]/30', icon: 'text-[#be123c]', tile: 'bg-[#ffe6ec] text-[#be123c]', bar: 'bg-[#e11d48]', onDark: 'text-[#fda4af]', chip: 'bg-gradient-to-br from-[#e11d48] to-[#be123c]' },
  violet: { badge: 'bg-[#efe8ff] text-[#5b21b6] ring-[#5b21b6]/30', icon: 'text-[#6d28d9]', tile: 'bg-[#efe8ff] text-[#6d28d9]', bar: 'bg-[#7c3aed]', onDark: 'text-[#c4b5fd]', chip: 'bg-gradient-to-br from-[#8b5cf6] to-[#6d28d9]' },
  teal: { badge: 'bg-[#dcf5f2] text-[#0f5a57] ring-[#0f5a57]/30', icon: 'text-[#0f766e]', tile: 'bg-[#dcf5f2] text-[#0f766e]', bar: 'bg-[#0d9488]', onDark: 'text-[#5eead4]', chip: 'bg-gradient-to-br from-[#0d9488] to-[#0f766e]' },
  sky: { badge: 'bg-[#e0f2fe] text-[#075985] ring-[#075985]/30', icon: 'text-[#0369a1]', tile: 'bg-[#e0f2fe] text-[#0369a1]', bar: 'bg-[#0284c7]', onDark: 'text-[#7dd3fc]', chip: 'bg-gradient-to-br from-[#0284c7] to-[#0369a1]' },
  orange: { badge: 'bg-[#ffecdc] text-[#9a3412] ring-[#9a3412]/30', icon: 'text-[#c2410c]', tile: 'bg-[#ffecdc] text-[#c2410c]', bar: 'bg-[#ea580c]', onDark: 'text-[#fdba74]', chip: 'bg-gradient-to-br from-[#ea580c] to-[#c2410c]' },
  slate: { badge: 'bg-surface text-muted ring-subtle', icon: 'text-muted', tile: 'bg-surface text-muted', bar: 'bg-control', onDark: 'text-white/70', chip: 'bg-gradient-to-br from-[#64748b] to-[#475569]' },
};

/** Spoločný základ odznaku; farbu dodá `TONE[tone].badge`. */
export const BADGE_BASE = 'inline-flex items-center rounded-full px-2.5 py-0.5 text-base font-semibold ring-1 ring-inset';
export const badge = (tone: Tone) => `${BADGE_BASE} ${TONE[tone].badge}`;

/** Tón podľa stavu; neznámy stav je neutrálny. */
export const STATUS_TONE: Record<string, Tone> = {
  // nehnuteľnosti a nábory
  aktivny: 'emerald', predany: 'violet', nedohodnuty: 'orange', archiv: 'slate', pridelene: 'sky', nepridelene: 'amber',
  // inzeráty
  rozpracovany: 'amber', rezervovany: 'sky', stiahnuty: 'slate',
};

/** Tón typu obchodu a poradia kroku v pipeline. */
export const TRANSACTION_TONE: Record<string, Tone> = { predaj: 'emerald', prenajom: 'violet' };
export const STEP_TONES: Tone[] = ['sky', 'teal', 'emerald', 'amber', 'orange', 'violet', 'rose'];

/** Farba ikony v menu podľa témy položky. */
import type { NavIcon } from './nav';
export const NAV_TONE: Record<NavIcon, Tone> = {
  overview: 'blue', kpi: 'violet', academy: 'amber', pipeline: 'teal', valuation: 'sky', unassigned: 'orange', property: 'teal', listing: 'rose',
  clients: 'sky', contracts: 'violet', tasks: 'emerald', calendar: 'amber', deadlines: 'rose', team: 'violet', financing: 'emerald', commission: 'amber',
  statement: 'emerald', revenue: 'emerald', ledger: 'teal', invoice: 'sky', credit: 'rose', aml: 'rose', 'docs-check': 'emerald', bell: 'amber',
  settings: 'slate', help: 'sky', 'web-leads': 'orange', legal: 'violet', drive: 'sky', issue: 'orange', announce: 'rose', chat: 'teal',
};
