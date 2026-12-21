import { createClient } from '@supabase/supabase-js';

/**
 * E-mail pre rolu Financie, keď maklér označí, že klient chce financovanie cez nás (set_financing_wanted, 0019).
 * Odosiela sa cez Resend HTTP API (RESEND_API_KEY, len server). Bez kľúča sa nič neodošle a označenie v CRM funguje ďalej.
 * Adresy príjemcov sú adresy aktívnych účtov s rolou Financie z tabuľky staff, nikdy nie pevne v kóde.
 */

export interface FinanceMailData {
  mandateId: string;
  title: string;
  propertyType: string | null;
  address: string | null;
  areaM2: number | null;
  askingPrice: number | null;
  branch: string | null;
  brokerName: string | null;
  brokerPhone: string | null;
  clientName: string | null;
  clientPhone: string | null;
  clientEmail: string | null;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const eur = (n: number) => new Intl.NumberFormat('sk-SK', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(n);

/** Odkaz do CRM na detail financovania; základ berie z NEXT_PUBLIC_SITE_URL. */
export function financeLink(base: string, mandateId: string): string {
  return `${base.replace(/\/+$/, '')}/crm/financovanie/${mandateId}/`;
}

/** Riadky popisu (štítok, hodnota), prázdne hodnoty sa vynechajú. */
function rows(d: FinanceMailData): [string, string][] {
  const property = [d.propertyType, d.address].filter(Boolean).join(', ');
  const parts: [string, string | null][] = [
    ['Nehnuteľnosť', property || d.title],
    ['Rozloha', d.areaM2 ? `${d.areaM2} m²` : null],
    ['Cena', d.askingPrice ? eur(d.askingPrice) : null],
    ['Pobočka', d.branch],
    ['Klient', d.clientName],
    ['Telefón klienta', d.clientPhone],
    ['E-mail klienta', d.clientEmail],
    ['Maklér', [d.brokerName, d.brokerPhone].filter(Boolean).join(', ') || null],
  ];
  return parts.filter((p): p is [string, string] => !!p[1]);
}

export function buildFinanceMail(d: FinanceMailData, base: string): { subject: string; text: string; html: string } {
  const link = financeLink(base, d.mandateId);
  const list = rows(d);
  const subject = `Klient chce financovanie cez nás: ${d.title}`.slice(0, 150);
  const text = [
    'Maklér označil, že klient chce financovanie cez nás.',
    '',
    ...list.map(([k, v]) => `${k}: ${v}`),
    '',
    `Otvoriť v CRM: ${link}`,
  ].join('\n');
  const html = `<!doctype html><html lang="sk"><body style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#16226B">
<p><strong>Maklér označil, že klient chce financovanie cez nás.</strong></p>
<table role="presentation" cellpadding="4" cellspacing="0" style="font-size:16px">
${list.map(([k, v]) => `<tr><td style="color:#555">${esc(k)}</td><td><strong>${esc(v)}</strong></td></tr>`).join('\n')}
</table>
<p><a href="${esc(link)}" style="display:inline-block;padding:12px 20px;background:#16226B;color:#fff;border-radius:8px;text-decoration:none">Otvoriť v CRM</a></p>
<p style="font-size:16px;color:#555">E-mail obsahuje osobné údaje klienta. Nepreposielajte ho ďalej.</p>
</body></html>`;
  return { subject, text, html };
}

/** E-maily aktívnych účtov Financie. Servisný kľúč sa použije len na toto čítanie. */
export async function financeRecipients(): Promise<string[]> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return [];
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await db.from('staff').select('email').eq('role', 'finance').eq('active', true);
  if (error || !data) return [];
  return (data as { email: string }[]).map((r) => r.email).filter((e) => /^[^\s@]+@[^\s@]+$/.test(e));
}

/** Odošle upozornenie Financiám. Vráti počet príjemcov, ktorým e-mail odišiel; chyba nikdy nevyhodí (označenie v CRM nesmie padnúť). */
export async function sendFinanceMail(d: FinanceMailData): Promise<number> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return 0;
  try {
    const to = await financeRecipients();
    if (to.length === 0) return 0;
    const base = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://rozia.najbyvanie.sk';
    const mail = buildFinanceMail(d, base);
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
