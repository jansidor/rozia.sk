/**
 * AML / KYC evidencia k náboru (migrácia 0025). CRM eviduje len fakt, že AML dotazník je prijatý a totožnosť overená, spôsob overenia,
 * riziko a schválenie adminom. Rodné čísla, čísla dokladov ani kópie dokladov sa neukladajú.
 */
export type AmlParty = 'predavajuci' | 'kupujuci';
export type AmlMethod = 'osobne' | 'video' | 'overovatel';
export type AmlRisk = 'nizky' | 'stredny' | 'vysoky';
export type AmlReview = 'caka' | 'schvaleny' | 'zamietnuty';

export const AML_PARTY_LABEL: Record<AmlParty, string> = { predavajuci: 'Predávajúci', kupujuci: 'Kupujúci' };
export const AML_METHOD_LABEL: Record<AmlMethod, string> = { osobne: 'Osobne', video: 'Videohovor', overovatel: 'Cez overovateľa' };
export const AML_RISK_LABEL: Record<AmlRisk, string> = { nizky: 'Nízke', stredny: 'Stredné', vysoky: 'Vysoké' };
export const AML_REVIEW_LABEL: Record<AmlReview, string> = { caka: 'Čaká na kontrolu', schvaleny: 'Schválený', zamietnuty: 'Zamietnutý' };

export interface AmlCheck {
  id: string; mandate_id: string; party: AmlParty; label: string; questionnaire_received: boolean; identity_verified: boolean;
  method: AmlMethod | null; risk: AmlRisk; note: string | null; review_status: AmlReview; updated_at: string;
  reviewed_at: string | null; review_note: string | null;
}

export interface AmlOverviewRow {
  mandate_id: string; title: string; broker_id: string; deal_step: number; created_at: string;
  sellers: number; buyers: number; approved: number; pending: number; rejected: number; high_risk: number;
}

const has = <T extends string>(map: Record<T, string>, v: string): v is T => Object.prototype.hasOwnProperty.call(map, v);
export const isParty = (v: string): v is AmlParty => has(AML_PARTY_LABEL, v);
export const isMethod = (v: string): v is AmlMethod => has(AML_METHOD_LABEL, v);
export const isRisk = (v: string): v is AmlRisk => has(AML_RISK_LABEL, v);
export const isDecision = (v: string): v is AmlReview => has(AML_REVIEW_LABEL, v);

/** Nábor je v poriadku, keď má aspoň jedného predávajúceho a všetky záznamy sú schválené. */
export function amlState(r: Pick<AmlOverviewRow, 'sellers' | 'buyers' | 'approved' | 'pending' | 'rejected'>): 'chyba' | 'caka' | 'zamietnuty' | 'ok' {
  if (r.sellers + r.buyers === 0 || r.sellers === 0) return 'chyba';
  if (r.rejected > 0) return 'zamietnuty';
  if (r.pending > 0) return 'caka';
  return 'ok';
}
export const AML_STATE_LABEL = { chyba: 'Chýba evidencia', caka: 'Čaká na kontrolu', zamietnuty: 'Zamietnutý záznam', ok: 'V poriadku' } as const;

/** Najprv nábory, ktoré treba riešiť (zamietnuté, chýbajúce, čakajúce), potom v poriadku; pri rovnosti vyššie riziko a staršie. */
export function sortAml(rows: AmlOverviewRow[]): AmlOverviewRow[] {
  const rank = { zamietnuty: 0, chyba: 1, caka: 2, ok: 3 } as const;
  return [...rows].sort((a, b) =>
    rank[amlState(a)] - rank[amlState(b)] || b.high_risk - a.high_risk || a.created_at.localeCompare(b.created_at));
}
