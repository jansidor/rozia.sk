/**
 * Hlásenia z Rozie na Discord (súkromný kanál radovan-janko): nahlásený problém a ranný súhrn.
 * Adresa webhooku je len v premennej prostredia ISSUE_WEBHOOK_URL (Vercel), nikde v kóde. Bez nej sa nič neposiela a Rozia funguje po starom.
 * Správy neobsahujú voľný text ani mená klientov, telefóny ani zmluvy: len čísla nehnuteľností (R0001), počty a odkaz do Rozie.
 */

export interface DiscordPayload { content: string; allowed_mentions: { parse: [] } }

const DISCORD_HOOK = /^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\//;

export const webhookUrl = (): string | null => {
  const u = process.env.ISSUE_WEBHOOK_URL;
  return u && DISCORD_HOOK.test(u) ? u : null;
};

export const caseLabel = (n: number | null | undefined): string => (n ? `R${String(n).padStart(4, '0')}` : 'bez čísla');

/** Bez voľného textu (môže obsahovať mená klientov): len kto hlási, stránka a odkaz na zoznam hlásení v Rozii. */
export function buildIssueDiscord(d: { who: string; role: string; page: string }, base: string): DiscordPayload {
  const b = base.replace(/\/+$/, '');
  return { content: `**Rozia: nahlásený problém**\n${d.who} (${d.role}) na ${b}${d.page}\nHlásenie: ${b}/crm/hlasenia/`.slice(0, 1900), allowed_mentions: { parse: [] } };
}

export interface MorningDigest {
  visits: number;
  deadlines: { kind: string; due: string; case_no: number | null }[];
  unowned: number;
}

const plural = (n: number, one: string, few: string, many: string): string => `${n} ${n === 1 ? one : n >= 2 && n <= 4 ? few : many}`;
const KIND: Record<string, string> = { rezervacia: 'rezervácia', sprostredkovanie: 'zmluva o sprostredkovaní', kupna: 'kúpna zmluva', ine: 'termín' };

export function buildMorningDiscord(d: MorningDigest, today: string, base: string): DiscordPayload | null {
  if (d.visits === 0 && d.deadlines.length === 0 && d.unowned === 0) return null;
  const b = base.replace(/\/+$/, '');
  const [y, m, day] = today.split('-');
  const lines = [`**Rozia: ráno ${Number(day)}. ${Number(m)}. ${y}**`];
  if (d.visits > 0) lines.push(`Obhliadky dnes: ${d.visits}. Kalendár: ${b}/crm/kalendar/`);
  if (d.deadlines.length > 0) {
    lines.push(`Končiace zmluvy a rezervácie (${plural(d.deadlines.length, 'lehota', 'lehoty', 'lehôt')}):`);
    for (const x of d.deadlines.slice(0, 15)) lines.push(`• ${caseLabel(x.case_no)}: ${KIND[x.kind] ?? 'termín'} do ${x.due.split('-').reverse().join('. ')}`);
    if (d.deadlines.length > 15) lines.push(`… a ďalších ${d.deadlines.length - 15}`);
  }
  if (d.unowned > 0) lines.push(`Nábory bez majiteľa: ${d.unowned}. ${b}/crm/nabory/bez-majitela/`);
  return { content: lines.join('\n').slice(0, 1900), allowed_mentions: { parse: [] } };
}

/** Dôvod neúspechu bez adresy webhooku a bez textu správy (ide do záznamu pádov). */
export type DiscordFailure = 'neplatná adresa webhooku' | 'sieťová chyba alebo čas vypršal' | `odpoveď Discordu ${number}`;

/** Pošle správu na webhook; chyba nikdy nevyhodí. Vráti null pri úspechu (alebo ak webhook nie je nastavený), inak dôvod neúspechu. */
export async function postDiscord(payload: DiscordPayload): Promise<DiscordFailure | null> {
  const raw = process.env.ISSUE_WEBHOOK_URL;
  if (!raw) return null;
  const hook = webhookUrl();
  if (!hook) return 'neplatná adresa webhooku';
  try {
    const res = await fetch(hook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(8000) });
    return res.ok ? null : `odpoveď Discordu ${res.status}`;
  } catch { return 'sieťová chyba alebo čas vypršal'; }
}
