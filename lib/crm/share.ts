import { DEAL_STEPS, STEP_COUNT, clampStep, type DealStep } from './deal';

/** Kód odkazu pre klienta: 48 hex znakov (24 náhodných bajtov, migrácia 0052). */
export const SHARE_TOKEN = /^[0-9a-f]{48}$/;
export const isShareToken = (v: unknown): v is string => typeof v === 'string' && SHARE_TOKEN.test(v);

export interface PublicDealStatus {
  step: DealStep;
  next: DealStep | null;
  /** Počet krokov celkom a koľko je dokončených (pri uzavretom obchode všetky). */
  total: number;
  finished: number;
  closed: boolean;
  /** Dátum poslednej zmeny kroku (ISO), alebo null. */
  since: string | null;
}

/**
 * Z odpovede verejnej funkcie deal_status_by_token zostaví to, čo smie klient vidieť: názov kroku a čo nasleduje.
 * Berie sa len číslo kroku; texty sú z kódu (lib/crm/deal.ts), takže z databázy nič iné ani prísť nemôže.
 */
export function publicStatus(row: { step: unknown; closed: unknown; step_at: unknown } | null | undefined): PublicDealStatus | null {
  if (!row) return null;
  const n = clampStep(row.step);
  const closed = row.closed === true;
  const step = DEAL_STEPS[n - 1]!;
  const sinceRaw = typeof row.step_at === 'string' ? row.step_at.slice(0, 10) : null;
  return {
    step,
    next: closed ? null : (DEAL_STEPS[n] ?? null),
    total: STEP_COUNT,
    finished: closed ? STEP_COUNT : n - 1,
    closed,
    since: sinceRaw && /^\d{4}-\d{2}-\d{2}$/.test(sinceRaw) ? sinceRaw : null,
  };
}

/** Jednoduchý popis kroku pre klienta. Nič z internej práce makléra (doklady, AML) sa neukazuje. */
export const CLIENT_STEP_TEXT: Record<number, string> = {
  1: 'Pripravujeme podklady a nehnuteľnosť na predaj.',
  2: 'Pripravuje sa a podpisuje rezervačná zmluva.',
  3: 'Čaká sa na úhradu rezervácie a vyrieši sa financovanie.',
  4: 'Pripravuje sa a podpisuje kúpna zmluva.',
  5: 'Návrh na vklad je na katastri, čaká sa na rozhodnutie.',
  6: 'Odovzdávame nehnuteľnosť a prepisujeme energie.',
  7: 'Obchod sa uzatvára.',
};
