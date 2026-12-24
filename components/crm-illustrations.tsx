import { useId } from 'react';

/** Vlastné plnofarebné ilustrácie pre Prehľad CRM (nekopírované z iného systému). Dekoratívne, preto aria-hidden. */
type P = { className?: string };

function Defs({ id, stops }: { id: string; stops: [string, string, string][] }) {
  return (
    <defs>
      {stops.map(([n, a, b]) => (
        <linearGradient key={n} id={`${id}-${n}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={a} />
          <stop offset="1" stopColor={b} />
        </linearGradient>
      ))}
    </defs>
  );
}

/** Zlatý pohár na modrom podstavci s rozetou a iskrami. */
export function TrophyArt({ className = '' }: P) {
  const id = useId().replace(/:/g, '');
  const u = (n: string) => `url(#${id}-${n})`;
  return (
    <svg aria-hidden viewBox="0 0 160 160" className={className} fill="none">
      <Defs id={id} stops={[['gold', '#ffe27a', '#f59e0b'], ['gold2', '#fbbf24', '#c2410c'], ['navy', '#3347b8', '#16226b'], ['rose', '#fb7185', '#be123c']]} />
      <circle cx="80" cy="84" r="62" fill="#fff3cf" />
      <circle cx="80" cy="84" r="46" fill="#ffe9a8" opacity=".7" />
      {/* uši */}
      <path d="M42 42h-9c-4 0-6 3-5 8 2 14 10 24 24 28" stroke={u('gold2')} strokeWidth="7" strokeLinecap="round" />
      <path d="M118 42h9c4 0 6 3 5 8-2 14-10 24-24 28" stroke={u('gold2')} strokeWidth="7" strokeLinecap="round" />
      {/* telo */}
      <path d="M42 30h76v26c0 24-17 40-38 40S42 80 42 56V30z" fill={u('gold')} />
      <path d="M42 30h18v26c0 20 6 33 20 40-21 0-38-16-38-40V30z" fill="#fff" opacity=".28" />
      <rect x="38" y="24" width="84" height="10" rx="5" fill={u('gold2')} />
      {/* hviezda */}
      <path d="M80 42l5.5 11.2 12.3 1.8-8.9 8.7 2.1 12.3L80 70.2l-11 5.8 2.1-12.3-8.9-8.7 12.3-1.8z" fill="#fff" />
      {/* stonka a podstavec */}
      <rect x="72" y="96" width="16" height="16" rx="3" fill={u('gold2')} />
      <rect x="58" y="110" width="44" height="10" rx="4" fill={u('gold')} />
      <rect x="46" y="120" width="68" height="22" rx="6" fill={u('navy')} />
      <rect x="66" y="127" width="28" height="8" rx="3" fill="#ffe27a" />
      {/* rozeta */}
      <path d="M118 112l-8 24 9-5 5 8 4-27z" fill={u('rose')} />
      <circle cx="120" cy="106" r="13" fill={u('rose')} />
      <circle cx="120" cy="106" r="7" fill="#ffe6ec" />
      <circle cx="120" cy="106" r="3" fill="#be123c" />
      {/* iskry */}
      <path d="M30 70l2.5 6 6 2.5-6 2.5L30 87l-2.5-6-6-2.5 6-2.5z" fill="#f59e0b" />
      <path d="M134 36l2 4.6 4.6 2-4.6 2-2 4.6-2-4.6-4.6-2 4.6-2z" fill="#0d9488" />
      <circle cx="26" cy="38" r="3" fill="#e11d48" />
    </svg>
  );
}

/** Budova (všetky nehnuteľnosti). */
export function BuildingArt({ className = '' }: P) {
  const id = useId().replace(/:/g, '');
  const u = (n: string) => `url(#${id}-${n})`;
  return (
    <svg aria-hidden viewBox="0 0 80 80" className={className} fill="none">
      <Defs id={id} stops={[['wall', '#2dd4bf', '#0f766e'], ['side', '#5eead4', '#0d9488'], ['roof', '#fcd34d', '#f59e0b']]} />
      <rect x="6" y="66" width="68" height="5" rx="2.5" fill="#0f766e" opacity=".25" />
      <rect x="14" y="18" width="30" height="50" rx="3" fill={u('wall')} />
      <rect x="44" y="32" width="22" height="36" rx="3" fill={u('side')} />
      <rect x="12" y="14" width="34" height="7" rx="3" fill={u('roof')} />
      {[0, 1, 2, 3].map((r) => [0, 1].map((c) => <rect key={`${r}${c}`} x={19 + c * 12} y={26 + r * 10} width="7" height="6" rx="1.5" fill="#e6fffb" />))}
      {[0, 1, 2].map((r) => <rect key={r} x="50" y={37 + r * 10} width="10" height="6" rx="1.5" fill="#e6fffb" />)}
      <rect x="26" y="56" width="8" height="12" rx="2" fill="#134e4a" />
    </svg>
  );
}

/** Domček so srdcom (moje nehnuteľnosti). */
export function HomeHeartArt({ className = '' }: P) {
  const id = useId().replace(/:/g, '');
  const u = (n: string) => `url(#${id}-${n})`;
  return (
    <svg aria-hidden viewBox="0 0 80 80" className={className} fill="none">
      <Defs id={id} stops={[['roof', '#fb7185', '#be123c'], ['wall', '#ffe6ec', '#fecdd3'], ['heart', '#fff', '#ffe6ec']]} />
      <rect x="8" y="68" width="64" height="4" rx="2" fill="#be123c" opacity=".2" />
      <rect x="16" y="34" width="48" height="34" rx="4" fill={u('wall')} />
      <path d="M6 38L40 10l34 28" stroke={u('roof')} strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="53" y="14" width="7" height="14" rx="2" fill="#be123c" />
      <path d="M40 60c-9-6-13-10-13-15a7 7 0 0 1 13-3.5A7 7 0 0 1 53 45c0 5-4 9-13 15z" fill={u('roof')} />
      <path d="M33 44a3 3 0 0 1 3-2" stroke="#fff" strokeWidth="2" strokeLinecap="round" opacity=".7" />
    </svg>
  );
}

/** Darček (narodeniny). */
export function GiftArt({ className = '' }: P) {
  const id = useId().replace(/:/g, '');
  const u = (n: string) => `url(#${id}-${n})`;
  return (
    <svg aria-hidden viewBox="0 0 80 80" className={className} fill="none">
      <Defs id={id} stops={[['box', '#fb7185', '#be123c'], ['lid', '#fda4af', '#e11d48'], ['rib', '#fde68a', '#f59e0b']]} />
      <rect x="8" y="68" width="64" height="4" rx="2" fill="#be123c" opacity=".2" />
      <rect x="14" y="36" width="52" height="32" rx="4" fill={u('box')} />
      <rect x="10" y="26" width="60" height="14" rx="4" fill={u('lid')} />
      <rect x="35" y="26" width="10" height="42" fill={u('rib')} />
      <path d="M40 26c-4-12-18-14-18-6 0 6 12 6 18 6zM40 26c4-12 18-14 18-6 0 6-12 6-18 6z" fill={u('rib')} />
      <circle cx="62" cy="14" r="2.5" fill="#0d9488" />
      <path d="M16 12l1.6 3.4 3.4 1.6-3.4 1.6L16 22l-1.6-3.4L11 17l3.4-1.6z" fill="#7c3aed" />
    </svg>
  );
}

/** Postava s odznakom (aktuálna pozícia). */
export function PersonBadgeArt({ className = '' }: P) {
  const id = useId().replace(/:/g, '');
  const u = (n: string) => `url(#${id}-${n})`;
  return (
    <svg aria-hidden viewBox="0 0 80 80" className={className} fill="none">
      <Defs id={id} stops={[['body', '#38bdf8', '#0369a1'], ['head', '#fde7c8', '#f5c79a'], ['star', '#fde68a', '#f59e0b']]} />
      <circle cx="40" cy="26" r="13" fill={u('head')} />
      <path d="M27 24c1-9 8-13 15-11 6 1 10 6 11 11-6-3-14-4-26 0z" fill="#16226b" />
      <path d="M12 72c0-16 12-26 28-26s28 10 28 26z" fill={u('body')} />
      <path d="M33 47l7 9 7-9" stroke="#e0f2fe" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="58" cy="52" r="9" fill={u('star')} />
      <path d="M58 46.5l1.6 3.3 3.6.5-2.6 2.5.6 3.6-3.2-1.7-3.2 1.7.6-3.6-2.6-2.5 3.6-.5z" fill="#fff" />
    </svg>
  );
}

/** Pohár s číslom úrovne (budúca pozícia). */
export function CupMiniArt({ className = '' }: P) {
  return <TrophyArt className={className} />;
}

/** Prázdny stav kalendára. */
export function CalendarArt({ className = '' }: P) {
  const id = useId().replace(/:/g, '');
  const u = (n: string) => `url(#${id}-${n})`;
  return (
    <svg aria-hidden viewBox="0 0 80 80" className={className} fill="none">
      <Defs id={id} stops={[['top', '#a78bfa', '#6d28d9'], ['page', '#fff', '#efe8ff']]} />
      <rect x="10" y="16" width="60" height="54" rx="8" fill={u('page')} stroke="#c4b5fd" strokeWidth="2" />
      <path d="M10 24a8 8 0 0 1 8-8h44a8 8 0 0 1 8 8v10H10z" fill={u('top')} />
      <rect x="22" y="9" width="6" height="14" rx="3" fill="#5b21b6" />
      <rect x="52" y="9" width="6" height="14" rx="3" fill="#5b21b6" />
      <path d="M31 46l18 14M49 46L31 60" stroke="#8b5cf6" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}
