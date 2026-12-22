// Čisté pomocné funkcie odberu kalendára (bez servera), aby sa dali testovať.
/** Kód odberu: 48 hexadecimálnych znakov (24 náhodných bajtov). */
export const FEED_TOKEN = /^[0-9a-f]{48}$/;
export const isFeedToken = (v: unknown): v is string => typeof v === 'string' && FEED_TOKEN.test(v);

/** Adresa odberu pre kalendár. `webcal` otvorí rovno Apple a Outlook, `https` patrí do Google kalendára. */
export const feedUrl = (siteUrl: string, token: string, scheme: 'https' | 'webcal' = 'https'): string =>
  `${scheme}://${siteUrl.replace(/^https?:\/\//, '').replace(/\/$/, '')}/api/kalendar/${token}/rozia.ics`;
