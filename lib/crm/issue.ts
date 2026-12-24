import { createClient } from '@supabase/supabase-js';
import { ISSUE_MAX, ISSUE_MIN } from './issue-limits';

/**
 * Hlásenie problému (0072): maklér napíše, čo nefunguje; adminom príde upozornenie v CRM, e-mail (Resend) a voliteľne správa na Discord.
 * Automaticky sa neposiela nič o klientoch: len meno a rola odosielateľa, stránka CRM a text, ktorý odosielateľ napísal sám.
 * Discord webhook je v ISSUE_WEBHOOK_URL (Vercel); bez neho alebo bez RESEND_API_KEY sa príslušný kanál preskočí a hlásenie ostane v CRM.
 */


/** Stránka CRM, z ktorej sa hlási (len cesta, bez parametrov); inak úvod. */
export function cleanIssuePage(v: unknown): string {
  const s = typeof v === 'string' ? v.trim() : '';
  return /^\/crm\/[a-z0-9/_-]*$/.test(s) && s.length <= 300 ? s : '/crm/';
}

export function issueMessageProblem(v: string): string | null {
  const t = v.trim();
  if (t.length < ISSUE_MIN) return 'Opíšte problém aspoň niekoľkými slovami.';
  if (t.length > ISSUE_MAX) return `Hlásenie môže mať najviac ${ISSUE_MAX} znakov.`;
  return null;
}

export interface IssueMailData { who: string; role: string; page: string; message: string }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function buildIssueMail(d: IssueMailData, base: string): { subject: string; text: string; html: string } {
  const link = `${base.replace(/\/+$/, '')}/crm/hlasenia/`;
  const page = `${base.replace(/\/+$/, '')}${d.page}`;
  const subject = `Rozia: nahlásený problém (${d.who})`.slice(0, 150);
  const text = [`${d.who} (${d.role}) nahlásil problém.`, '', `Stránka: ${page}`, '', d.message, '', `Všetky hlásenia: ${link}`].join('\n');
  const html = `<!doctype html><html lang="sk"><body style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#16226B">
<p><strong>${esc(d.who)}</strong> (${esc(d.role)}) nahlásil problém.</p>
<p style="color:#555">Stránka: <a href="${esc(page)}">${esc(d.page)}</a></p>
<blockquote style="margin:0;padding:8px 14px;border-left:4px solid #6FA8FF;white-space:pre-wrap">${esc(d.message)}</blockquote>
<p><a href="${esc(link)}" style="display:inline-block;padding:12px 20px;background:#16226B;color:#fff;border-radius:8px;text-decoration:none">Otvoriť hlásenia</a></p>
</body></html>`;
  return { subject, text, html };
}

/** Text pre Discord (limit 2000 znakov na správu); bez zmienok (@everyone a pod.). */
export function buildIssueWebhook(d: IssueMailData, base: string): { content: string; allowed_mentions: { parse: [] } } {
  const content = `**Rozia: nahlásený problém**\n${d.who} (${d.role}) na ${base.replace(/\/+$/, '')}${d.page}\n>>> ${d.message}`.slice(0, 1900);
  return { content, allowed_mentions: { parse: [] } };
}

async function adminEmails(): Promise<string[]> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return [];
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await db.from('staff').select('email').eq('role', 'admin').eq('active', true);
  if (error || !data) return [];
  return (data as { email: string }[]).map((r) => r.email).filter((e) => /^[^\s@]+@[^\s@]+$/.test(e));
}

/** Rozošle e-mail adminom a správu na Discord. Chyba nikdy nevyhodí (hlásenie je už uložené). Vráti, koľko kanálov uspelo. */
export async function notifyIssue(d: IssueMailData): Promise<number> {
  const base = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://rozia.najbyvanie.sk';
  let ok = 0;
  const apiKey = process.env.RESEND_API_KEY;
  if (apiKey) {
    try {
      const mail = buildIssueMail(d, base);
      const from = process.env.MAIL_FROM ?? 'Rozia <rozia@rozia.najbyvanie.sk>';
      for (const address of await adminEmails()) {
        const res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ from, to: [address], subject: mail.subject, text: mail.text, html: mail.html }),
          signal: AbortSignal.timeout(8000),
        });
        if (res.ok) ok += 1;
      }
    } catch { /* hlásenie je uložené, e-mail je len doplnok */ }
  }
  const hook = process.env.ISSUE_WEBHOOK_URL;
  if (hook && /^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\//.test(hook)) {
    try {
      const res = await fetch(hook, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildIssueWebhook(d, base)), signal: AbortSignal.timeout(8000),
      });
      if (res.ok) ok += 1;
    } catch { /* ako vyššie */ }
  }
  return ok;
}
