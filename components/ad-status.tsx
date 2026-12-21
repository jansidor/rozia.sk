import { AD_STATUS_LABEL, PORTALS, type AdStatus, type Portal, type PortalState } from '@/lib/crm/ads';

const pill = 'inline-flex items-center rounded-full px-2.5 py-0.5 text-base font-semibold ring-1 ring-inset';
const STATUS: Record<AdStatus, string> = {
  rozpracovany: 'bg-warning-bg text-warning ring-warning/30',
  aktivny: 'bg-green-50 text-success ring-success/30',
  rezervovany: 'bg-info-bg text-info ring-info/30',
  predany: 'bg-green-500 text-green-950 ring-green-700/40',
  stiahnuty: 'bg-surface text-muted ring-subtle',
};
export function AdStatusBadge({ status, className = '' }: { status: AdStatus; className?: string }) {
  return <span className={`${pill} ${STATUS[status]} ${className}`}>{AD_STATUS_LABEL[status]}</span>;
}

export interface PortalRow { portal: Portal; state: PortalState; external_url: string | null; views: number | null; views_at: string | null; last_error: string | null; confirmed_at: string | null }

export const portalStateLabel = (portal: Portal, state: PortalState | undefined): string =>
  state === 'zverejneny' ? 'Zverejnený'
  : state === 'caka' ? (PORTALS[portal].connected ? 'Čaká na odoslanie' : 'Potvrdený, čaká na napojenie portálu')
  : state === 'chyba' ? 'Chyba pri odoslaní'
  : state === 'stiahnuty' ? 'Stiahnutý z portálu'
  : 'Nezverejnený';
