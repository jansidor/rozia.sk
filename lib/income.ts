import { site } from './site';

export interface IncomeInput {
  /** N – počet obchodov za rok */
  deals: number;
  /** P – priemerná predajná cena */
  price: number;
  /** r – provízia RK z ceny bez DPH (0,03 = 3 %) */
  commissionRate: number;
  /** Počet uzavretých obchodov pred štartom simulácie (určuje začiatočnú úroveň) */
  startDeals: number;
  /** M – vlastné náklady na obchod */
  costPerDeal: number;
  mode: 'first-year' | 'steady';
}

export interface IncomeResult {
  grossPerDeal: number;
  gross: number;
  agentPayout: number;
  companyDollar: number;
  effectiveShare: number;
  fees: number;
  costs: number;
  net: number;
  netMonthly: number;
  paidMonths: number;
  dealsByShare: { share: number; deals: number; payout: number }[];
}

/** Podiel makléra podľa počtu jeho uzavretých obchodov PRED týmto obchodom (úrovne ako v Rozii, najviac 70 %). */
export function shareFor(dealsBefore: number): number {
  const { tiers } = site.career;
  let share: number = tiers[0].share;
  for (const t of tiers) if (dealsBefore >= t.from) share = t.share;
  return share;
}

/**
 * Simuluje obchody rovnomerne v roku. Podiel každého obchodu sa určí podľa počtu uzavretých obchodov
 * pred ním (startDeals + obchody simulácie), rovnako ako v Rozii. Obchod, ktorým maklér dosiahne vyššiu
 * úroveň, sa ešte počíta starým podielom.
 */
export function calculateIncome(input: IncomeInput): IncomeResult {
  const { deals, price, commissionRate, startDeals, costPerDeal, mode } = input;
  const G = price * commissionRate;
  const byShare = new Map<number, { deals: number; payout: number }>();
  let payout = 0;

  for (let i = 0; i < deals; i++) {
    const share = shareFor(startDeals + i);
    const a = G * share;
    payout += a;
    const row = byShare.get(share) ?? { deals: 0, payout: 0 };
    byShare.set(share, { deals: row.deals + 1, payout: row.payout + a });
  }

  const gross = deals * G;
  const paidMonths = mode === 'steady' ? 12 : 12 - site.career.freeMonths;
  const fees = paidMonths * site.career.monthlyFee;
  const costs = deals * costPerDeal;
  const net = payout - fees - costs;
  return {
    grossPerDeal: G,
    gross,
    agentPayout: payout,
    companyDollar: gross - payout,
    effectiveShare: gross > 0 ? payout / gross : 0,
    fees,
    costs,
    net,
    netMonthly: net / 12,
    paidMonths,
    dealsByShare: [...byShare.entries()].sort((a, b) => a[0] - b[0]).map(([share, v]) => ({ share, ...v })),
  };
}
