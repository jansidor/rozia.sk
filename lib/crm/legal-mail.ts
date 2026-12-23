import { createClient } from '@supabase/supabase-js';
import { CONTRACT_KIND_LABEL, type ContractKind } from './legal';
import { DEADLINE_KINDS, type DeadlineKind } from './deadlines';

/**
 * E-mail právnikom, keď maklér odošle žiadosť o zmluvu (send_to_legal, 0029): čo treba vypracovať a dokedy.
 * Termín sú lehoty náboru (mandate_deadlines, 0049), ktoré maklér zadal. Bez nich e-mail povie, že termín nie je zadaný.
 * Neobsahuje osobné údaje klienta ani vlastníkov, len názov náboru, druh zmluvy, pokyny makléra a odkaz do CRM.
 * Odosiela sa cez Resend (RESEND_API_KEY, len server). Bez kľúča sa nič neodošle a žiadosť v CRM funguje ďalej.
 * Adresy sú z tabuľky staff (aktívny účet s rolou lawyer), nikdy nie pevne v kóde.
 */

export interface LegalMailData {
  requestId: string;
  mandateTitle: string;
  kind: ContractKind;
  instructions: string | null;
  brokerName: string | null;
  deadlines: { kind: DeadlineKind; due_date: string; label: string | null }[];
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const skDate = (iso: string) => { const [y, m, d] = iso.split('-'); return `${Number(d)}. ${Number(m)}. ${y}`; };
const kindLabel = (k: DeadlineKind, label: string | null) => (k === 'ine' && label ? label : DEADLINE_KINDS.find((x) => x.value === k)?.label ?? 'Termín');

export function legalLink(base: string, requestId: string): string {
  return `${base.replace(/\/+$/, '')}/crm/pravnik/${requestId}/`;
}

/** Riadky termínov zoradené podľa dátumu, napr. „Kúpna zmluva: termín: 15. 1. 2027“. */
export function deadlineLines(list: LegalMailData['deadlines']): string[] {
  return list.slice().sort((a, b) => a.due_date.localeCompare(b.due_date)).map((d) => `${kindLabel(d.kind, d.label)}: ${skDate(d.due_date)}`);
}

export function buildLegalMail(d: LegalMailData, base: string): { subject: string; text: string; html: string } {
  const link = legalLink(base, d.requestId);
  const kind = CONTRACT_KIND_LABEL[d.kind];
  const dl = deadlineLines(d.deadlines);
  const subject = `Nová žiadosť o zmluvu: ${kind}, ${d.mandateTitle}`.slice(0, 150);
  const rows: [string, string][] = [
    ['Nábor', d.mandateTitle],
    ['Čo treba vypracovať', kind],
    ['Maklér', d.brokerName ?? ''],
    ['Pokyny makléra', d.instructions ?? ''],
  ];
  const shown = rows.filter(([, v]) => v);
  const text = [
    'Maklér odoslal žiadosť o zmluvu.',
    '',
    ...shown.map(([k, v]) => `${k}: ${v}`),
    'Dokedy:',
    ...(dl.length ? dl.map((l) => `  ${l}`) : ['  Termín nie je zadaný, dohodnite ho s maklérom.']),
    '',
    `Otvoriť v CRM: ${link}`,
  ].join('\n');
  const html = `<!doctype html><html lang="sk"><body style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#16226B">
<p><strong>Maklér odoslal žiadosť o zmluvu.</strong></p>
<table role="presentation" cellpadding="4" cellspacing="0" style="font-size:16px">
${shown.map(([k, v]) => `<tr><td style="color:#555;vertical-align:top">${esc(k)}</td><td><strong>${esc(v)}</strong></td></tr>`).join('\n')}
<tr><td style="color:#555;vertical-align:top">Dokedy</td><td><strong>${dl.length ? dl.map(esc).join('<br>') : 'Termín nie je zadaný, dohodnite ho s maklérom.'}</strong></td></tr>
</table>
<p><a href="${esc(link)}" style="display:inline-block;padding:12px 20px;background:#16226B;color:#fff;border-radius:8px;text-decoration:none">Otvoriť v CRM</a></p>
<p style="font-size:16px;color:#555">Podklady a údaje strán sú len v CRM. Nepreposielajte tento e-mail ďalej.</p>
</body></html>`;
  return { subject, text, html };
}

/** E-maily aktívnych právnikov. Servisný kľúč sa použije len na toto čítanie. */
export async function lawyerRecipients(): Promise<string[]> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return [];
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await db.from('staff').select('email').eq('role', 'lawyer').eq('active', true);
  if (error || !data) return [];
  return (data as { email: string }[]).map((r) => r.email).filter((e) => /^[^\s@]+@[^\s@]+$/.test(e));
}

/** Odošle upozornenie právnikom. Vráti počet odoslaných; chyba nikdy nevyhodí (žiadosť nesmie padnúť kvôli e-mailu). */
export async function sendLegalMail(d: LegalMailData): Promise<number> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return 0;
  try {
    const to = await lawyerRecipients();
    if (to.length === 0) return 0;
    const base = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://rozia.najbyvanie.sk';
    const mail = buildLegalMail(d, base);
    const from = process.env.MAIL_FROM ?? 'Rozia <rozia@rozia.najbyvanie.sk>';
    let sent = 0;
    for (const address of to) {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to: [address], subject: mail.subject, text: mail.text, html: mail.html }),
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) sent += 1;
    }
    return sent;
  } catch {
    return 0;
  }
}
