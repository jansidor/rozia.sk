/**
 * Hlásenia z Rozie na Discord (súkromný kanál radovan-janko): nahlásený problém a ranný súhrn.
 * Adresa webhooku je len v premennej prostredia ISSUE_WEBHOOK_URL (Vercel), nikde v kóde. Bez nej sa nič neposiela a Rozia funguje po starom.
 * Správy neobsahujú mená klientov, telefóny ani zmluvy: len čísla nehnuteľností (R0001), počty a odkaz do Rozie.
 */

export interface DiscordPayload { content: string; allowed_mentions: { parse: [] } }

const DISCORD_HOOK = /^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\//;

export const webhookUrl = (): string | null => {
  const u = process.env.ISSUE_WEBHOOK_URL;
  return u && DISCORD_HOOK.test(u) ? u : null;
};

/** Voľný text od používateľa môže obsahovať osobné údaje: e-maily, telefóny, rodné čísla, IBAN a dlhé čísla sa nahradia. */
export function scrubPersonalData(s: string): string {
  return s
    .replace(/[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){3,7}(?:\s?[A-Z0-9]{1,4})?/g, '[IBAN]')
    .replace(/[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+/g, '[e-mail]')
    .replace(/(?:\+|00)?\d(?:[\s/-]?\d){5,}/g, '[číslo]');
}

export const caseLabel = (n: number | null | undefined): string => (n ? `R${String(n).padStart(4, '0')}` : 'bez čísla');

export function buildIssueDiscord(d: { who: string; role: string; page: string; message: string }, base: string): DiscordPayload {
  const b = base.replace(/\/+$/, '');
  const content = `**Rozia: nahlásený problém**\n${d.who} (${d.role}) na ${b}${d.page}\n>>> ${scrubPersonalData(d.message)}`.slice(0, 1900);
  return { content, allowed_mentions: { parse: [] } };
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

/** Pošle správu na webhook; chyba nikdy nevyhodí. Vráti true, ak Discord správu prijal. */
export async function postDiscord(payload: DiscordPayload): Promise<boolean> {
  const hook = webhookUrl();
  if (!hook) return false;
  try {
    const res = await fetch(hook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(8000) });
    return res.ok;
  } catch { return false; }
}
