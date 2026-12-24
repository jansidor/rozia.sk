/**
 * Upozornenia do telefónu (Web Push, migrácia 0054): čisté funkcie na text upozornenia a kontrolu vstupu z prehliadača.
 * Text upozornenia sa zobrazí aj na zamknutej obrazovke, preto NIKDY neobsahuje meno, telefón, e-mail ani správu klienta,
 * len druh udalosti (a pri zhode názov ponuky z inzerátu, ktorý je verejný).
 */
export interface PushPayload { title: string; body: string; url: string; tag: string }

const LEAD_BODY: Record<string, string> = {
  kontakt: 'Správa z kontaktného formulára. Otvorte a ozvite sa.',
  dopyt: 'Dopyt k inzerátu. Otvorte a ozvite sa.',
  ocenenie: 'Žiadosť o ocenenie. Otvorte a ozvite sa.',
  kariera: 'Záujem o prácu makléra. Otvorte dopyty.',
};

export function leadPush(kind: string): PushPayload {
  return { title: 'Nový dopyt z webu', body: LEAD_BODY[kind] ?? 'Nový dopyt. Otvorte a ozvite sa.', url: '/crm/dopyty/', tag: 'lead' };
}

const clients = (n: number) => (n === 1 ? '1 vášmu klientovi' : `${n} vašim klientom`);

/** Ponuka, ktorá sa hodí k tomu, čo klient hľadá. Bez mena klienta, len počet. */
export function matchPush(listingId: string, listingTitle: string, count: number): PushPayload {
  return {
    title: 'Nová ponuka sa hodí pre klienta',
    body: `${listingTitle.replace(/\s+/g, ' ').trim().slice(0, 80)}: hodí sa ${clients(count)}. Pošlite im ju.`,
    url: `/crm/inzeraty/${listingId}/`,
    tag: `match-${listingId}`,
  };
}

/**
 * Správy medzi kolegami (0076). Text správy, meno odosielateľa ani nadpis oznamu sa do upozornenia NEDÁVAJÚ:
 * upozornenie sa ukáže aj na zamknutej obrazovke.
 */
export const DM_PUSH: PushPayload = { title: 'Nová správa v Rozii', body: 'Máte novú súkromnú správu. Otvorte Rozia a prečítajte si ju.', url: '/crm/spravy/', tag: 'dm' };
export const ANNOUNCE_PUSH: PushPayload = { title: 'Nový oznam v Rozii', body: 'Váš manažér pridal oznam. Otvorte Rozia a prečítajte si ho.', url: '/crm/oznamy/', tag: 'announce' };
export const CHAT_PUSH: PushPayload = { title: 'Nové správy v chate', body: 'V spoločnom chate Rozie sú nové správy.', url: '/crm/spravy/', tag: 'chat' };

export const TEST_PUSH: PushPayload = { title: 'Rozia', body: 'Upozornenia fungujú. Takto budete dostávať nové dopyty.', url: '/crm/ucet/', tag: 'test' };

/** Adresa z upozornenia smie viesť len do CRM (stráži aj service worker). */
export const isCrmUrl = (u: unknown): u is string => typeof u === 'string' && /^\/crm\/[a-z0-9/_-]*$/i.test(u);

const B64URL = /^[A-Za-z0-9_-]+={0,2}$/;

export interface SubscriptionInput { endpoint: string; p256dh: string; auth: string }

/** Predplatné z prehliadača (PushSubscription.toJSON()) → hodnoty pre save_push_subscription, alebo null. */
export function parseSubscription(raw: unknown): SubscriptionInput | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  const endpoint = r.endpoint, p256dh = r.keys?.p256dh, auth = r.keys?.auth;
  if (typeof endpoint !== 'string' || typeof p256dh !== 'string' || typeof auth !== 'string') return null;
  if (endpoint.length > 1000 || !/^https:\/\/[^\s]+$/.test(endpoint)) return null;
  if (p256dh.length > 200 || auth.length > 100 || !B64URL.test(p256dh) || !B64URL.test(auth)) return null;
  return { endpoint, p256dh, auth };
}
