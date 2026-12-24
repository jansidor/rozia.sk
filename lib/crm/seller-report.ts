/**
 * Správa pre predávajúceho: z poznámok „Obhliadka: …“ a otvorených úloh k náboru sa zloží návrh e-mailu.
 * Je to len návrh, maklér ho skontroluje, upraví a odošle sám. Do textu nejdú kontakty ani čísla dokladov záujemcov.
 */
import { redactPersonalNumbers } from './voice';

export const VISIT_PREFIX = 'Obhliadka:';
export const SELLER_REPORT_MAX = 4000;

export interface ReportNote { body: string; created_at: string }
export interface ReportTask { title: string; due_date: string | null }
export interface SellerReportInput {
  clientName: string | null;
  brokerName: string;
  title: string;
  address: string | null;
  askingPrice: number | null;
  listedSince: string;
  notes: ReportNote[];
  tasks: ReportTask[];
  now?: Date;
}

const money = (n: number) => `${new Intl.NumberFormat('sk-SK', { maximumFractionDigits: 0 }).format(n).replace(/[\u00a0\u202f]/g, ' ')} €`;
const day = (iso: string) => new Intl.DateTimeFormat('sk-SK', { timeZone: 'Europe/Bratislava', day: 'numeric', month: 'numeric', year: 'numeric' }).format(new Date(iso));

/** Vyhodí e-maily, telefónne čísla a čísla dokladov. Mená záujemcov z voľného textu spoľahlivo odstrániť nejde, preto maklér text kontroluje. */
export function stripContacts(s: string): string {
  return redactPersonalNumbers(
    s.replace(/[\u0000-\u0009\u000b-\u001f\u007f<>]/g, ' ')
      .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '')
      .replace(/(?:\+|00)\d[\d\s/-]{7,}\d/g, '')
      .replace(/\b0\d{3}[\s/]?\d{3}[\s/]?\d{3}\b/g, '')
      .replace(/[ \t]+/g, ' '),
  ).trim();
}

export function visitNotes(notes: ReportNote[]): ReportNote[] {
  return notes.filter((n) => n.body.startsWith(VISIT_PREFIX)).sort((a, b) => a.created_at.localeCompare(b.created_at));
}

export function buildSellerReport(i: SellerReportInput): { subject: string; text: string } {
  const now = i.now ?? new Date();
  const visits = visitNotes(i.notes);
  const days = Math.max(0, Math.floor((now.getTime() - new Date(i.listedSince).getTime()) / 86_400_000));
  const name = i.clientName ? stripContacts(i.clientName).slice(0, 60) : '';
  const lines: string[] = [name ? `Dobrý deň, ${name},` : 'Dobrý deň,', '', `posielam Vám prehľad, ako sa darí predaju: ${stripContacts(i.title)}${i.address ? `, ${stripContacts(i.address)}` : ''}.`, ''];
  lines.push(`Nehnuteľnosť ponúkame ${days} ${days === 1 ? 'deň' : days >= 2 && days <= 4 ? 'dni' : 'dní'}${i.askingPrice ? `, vyvolávacia cena ${money(i.askingPrice)}` : ''}.`);
  lines.push(visits.length === 0 ? 'Zatiaľ sme nerobili žiadnu obhliadku.' : `Počet obhliadok: ${visits.length}.`);
  if (visits.length) {
    lines.push('', 'Ako obhliadky dopadli:');
    for (const v of visits.slice(-8)) lines.push(`- ${day(v.created_at)}: ${stripContacts(v.body.slice(VISIT_PREFIX.length)).replace(/\s*\n+\s*/g, ' ').slice(0, 500)}`);
  }
  const open = i.tasks.slice(0, 5);
  lines.push('', 'Čo bude ďalej:');
  if (open.length) for (const t of open) lines.push(`- ${stripContacts(t.title)}${t.due_date ? ` (do ${day(t.due_date)})` : ''}`);
  else lines.push('- Pokračujeme v inzercii a dohadovaní obhliadok. Ozvem sa, keď budú novinky.');
  lines.push('', 'Ak máte otázky alebo chcete niečo zmeniť, stačí odpovedať na tento e-mail.', '', 'S pozdravom', stripContacts(i.brokerName).slice(0, 60) || 'Váš maklér', 'Rozia');
  return { subject: 'Ako sa darí predaju Vašej nehnuteľnosti', text: lines.join('\n').slice(0, SELLER_REPORT_MAX) };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Odošle správu klientovi (Resend ako ostatné e-maily, odpoveď ide maklérovi). Nikdy nevyhodí. */
export async function sendSellerReportMail(to: string, replyTo: string, subject: string, text: string): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY;
  const ok = (e: string) => /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(e) && e.length <= 254;
  if (!apiKey || !ok(to) || !ok(replyTo) || text.trim().length === 0 || text.length > SELLER_REPORT_MAX) return false;
  try {
    const html = `<!doctype html><html lang="sk"><body style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#16226B">${text.split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('')}</body></html>`;
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: process.env.MAIL_FROM ?? 'Rozia <rozia@rozia.najbyvanie.sk>', to: [to], reply_to: replyTo, subject, text, html }),
      signal: AbortSignal.timeout(8000),
    });
    return res.ok;
  } catch {
    return false;
  }
}
