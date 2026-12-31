import { badge, type Tone } from '@/lib/crm/tone';
import { AD_STATUS_LABEL, portalConnected, type AdStatus, type Portal, type PortalState } from '@/lib/crm/ads';

const STATUS: Record<AdStatus, Tone> = { rozpracovany: 'amber', aktivny: 'emerald', rezervovany: 'sky', predany: 'violet', stiahnuty: 'slate' };
export function AdStatusBadge({ status, className = '' }: { status: AdStatus; className?: string }) {
  return <span className={`${badge(STATUS[status])} ${className}`}>{AD_STATUS_LABEL[status]}</span>;
}

export interface PortalRow { portal: Portal; state: PortalState; external_url: string | null; views: number | null; views_at: string | null; last_error: string | null; confirmed_at: string | null; exported_at?: string | null }

export const portalStateLabel = (portal: Portal, state: PortalState | undefined, exportedAt?: string | null): string =>
  state === 'zverejneny' ? 'Zverejnený'
  : state === 'caka' ? (exportedAt ? 'Odovzdaný portálu' : portalConnected(portal) ? 'Čaká na stiahnutie portálom' : 'Potvrdený, čaká na napojenie portálu')
  : state === 'chyba' ? 'Chyba pri odoslaní'
  : state === 'stiahnuty' ? 'Stiahnutý z portálu'
  : 'Nezverejnený';
