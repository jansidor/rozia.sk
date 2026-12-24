import { useId } from 'react';

/**
 * Vlastné pokojné dvojfarebné ilustrácie pre Prehľad CRM (nekopírované z iného systému):
 * tmavý obrys, svetlá výplň, jeden akcent. Dekoratívne, preto aria-hidden.
 */
type P = { className?: string };
const S = { strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

/** Zlatý pohár s tmavomodrým podstavcom. */
export function TrophyArt({ className = '' }: P) {
  const id = useId().replace(/:/g, '');
  return (
    <svg aria-hidden viewBox="0 0 120 120" className={className} fill="none">
      <defs>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fcd665" /><stop offset="1" stopColor="#d98a0b" /></linearGradient>
        <linearGradient id={`${id}n`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#2a3fa8" /><stop offset="1" stopColor="#16226b" /></linearGradient>
      </defs>
      <path d="M34 28H22c-3 0-4.500 2-4 5 2 13 9 21 20 24M86 28h12c3 0 4.500 2 4 5-2 13-9 21-20 24" stroke="#d98a0b" strokeWidth="5" strokeLinecap="round" />
      <path d="M32 18h56v28c0 18-12.500 30-28 30S32 64 32 46V18z" fill={`url(#${id}g)`} />
      <path d="M32 18h14v28c0 14 5 24 14 30-15.500 0-28-12-28-30V18z" fill="#fff" opacity=".25" />
      <rect x="28" y="13" width="64" height="8" rx="4" fill="#d98a0b" />
      <rect x="54" y="74" width="12" height="16" rx="2" fill="#d98a0b" />
      <rect x="42" y="88" width="36" height="8" rx="3" fill={`url(#${id}g)`} />
      <rect x="34" y="96" width="52" height="14" rx="4" fill={`url(#${id}n)`} />
      <rect x="50" y="101" width="20" height="4" rx="2" fill="#fcd665" />
      <path d="M60 28l4 8.200 9 1.300-6.500 6.300 1.500 9-8-4.200-8 4.200 1.500-9-6.500-6.300 9-1.300z" fill="#fff" />
    </svg>
  );
}

/** Budova (všetky nehnuteľnosti). */
export function BuildingArt({ className = '' }: P) {
  return (
    <svg aria-hidden viewBox="0 0 64 64" className={className} fill="none">
      <rect x="10" y="10" width="28" height="46" rx="3" fill="#ccfbf1" stroke="#0f766e" {...S} />
      <rect x="38" y="26" width="16" height="30" rx="3" fill="#99f6e4" stroke="#0f766e" {...S} />
      <path d="M17 20h4M27 20h4M17 29h4M27 29h4M17 38h4M27 38h4M44 34h4M44 43h4" stroke="#0f766e" {...S} />
      <path d="M21 56v-8h8v8" stroke="#0f766e" {...S} />
    </svg>
  );
}

/** Domček so srdcom (moje nehnuteľnosti). */
export function HomeHeartArt({ className = '' }: P) {
  return (
    <svg aria-hidden viewBox="0 0 64 64" className={className} fill="none">
      <path d="M10 30L32 11l22 19v24a3 3 0 0 1-3 3H13a3 3 0 0 1-3-3z" fill="#ffe4ea" stroke="#be123c" {...S} />
      <path d="M32 46c-7-4.500-10-7.500-10-11.500a5.500 5.500 0 0 1 10-3 5.500 5.500 0 0 1 10 3c0 4-3 7-10 11.500z" fill="#be123c" />
    </svg>
  );
}

/** Darček (narodeniny). */
export function GiftArt({ className = '' }: P) {
  return (
    <svg aria-hidden viewBox="0 0 64 64" className={className} fill="none">
      <rect x="10" y="26" width="44" height="28" rx="3" fill="#ffe4ea" stroke="#be123c" {...S} />
      <rect x="8" y="18" width="48" height="10" rx="3" fill="#fecdd3" stroke="#be123c" {...S} />
      <path d="M32 18v36" stroke="#be123c" {...S} />
      <path d="M32 18c-3-8-13-9-13-3.500 0 3.500 7 3.500 13 3.500zM32 18c3-8 13-9 13-3.500 0 3.500-7 3.500-13 3.500z" stroke="#be123c" {...S} />
    </svg>
  );
}

/** Odznak úrovne (aktuálna pozícia). */
export function PersonBadgeArt({ className = '' }: P) {
  return (
    <svg aria-hidden viewBox="0 0 64 64" className={className} fill="none">
      <path d="M32 7l20 7v15c0 13-8.500 23-20 28C20.500 52 12 42 12 29V14z" fill="#e0f2fe" stroke="#0369a1" {...S} />
      <circle cx="32" cy="27" r="6.500" fill="#0369a1" />
      <path d="M20 43c2-6 7-9 12-9s10 3 12 9" stroke="#0369a1" {...S} />
    </svg>
  );
}

/** Pohár pre budúcu pozíciu. */
export function CupMiniArt({ className = '' }: P) {
  return <TrophyArt className={className} />;
}

/** Prázdny stav kalendára. */
export function CalendarArt({ className = '' }: P) {
  return (
    <svg aria-hidden viewBox="0 0 64 64" className={className} fill="none">
      <rect x="9" y="13" width="46" height="42" rx="6" fill="#f3efff" stroke="#6d28d9" {...S} />
      <path d="M9 25h46M21 8v10M43 8v10" stroke="#6d28d9" {...S} />
      <path d="M26 35l12 12M38 35L26 47" stroke="#6d28d9" {...S} />
    </svg>
  );
}
