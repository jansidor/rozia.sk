const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const BACK = new RegExp(`^/crm/(nabory|pravnik|financovanie)/${UUID}/(\\?zalozka=(dokumentacia|komunikacia))?$`, 'i');

/** Návratová adresa po nahratí, zmazaní alebo kroku žiadosti: len detail náboru (aj so záložkou Dokumentácia) alebo žiadosti (nie voľné presmerovanie z formulára). */
export const safeBack = (value: unknown, fallback: string): string => (typeof value === 'string' && BACK.test(value) ? value : fallback);
