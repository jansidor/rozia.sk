/**
 * Potvrdzujúci e-mail klientovi po odoslaní kontaktného formulára na webe (kind kontakt alebo dopyt).
 * Odosiela sa cez Resend HTTP API (RESEND_API_KEY, MAIL_FROM), rovnako ako e-mail Financiám. Bez kľúča sa nič neodošle
 * a formulár funguje ďalej. Chyba odoslania nikdy nezhodí uloženie dopytu.
 * Ochrana proti zneužitiu formulára na posielanie pošty cudzím adresám: na jednu adresu najviac jeden potvrdzujúci e-mail za 24 hodín.
 */
import { createClient } from '@supabase/supabase-js';
import { site } from '@/lib/site';

export const ACK_KINDS: readonly string[] = ['kontakt', 'dopyt'];

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Oslovenie: len krátke meno bez riadkov a zátvoriek, inak všeobecné. */
export function greeting(name: string): string {
  const n = name.replace(/[\r\n<>]/g, ' ').trim();
  return n && n.length <= 60 ? `Dobrý deň, ${n},` : 'Dobrý deň,';
}

export function buildLeadAck(name: string): { subject: string; text: string; html: string } {
  const hello = greeting(name);
  const lines = [
    'ďakujeme za vašu správu, prijali sme ju. Ozve sa vám maklér NajBývanie, čo najskôr to bude možné.',
    `Ak by ste chceli niečo doplniť, odpovedzte na tento e-mail alebo nám napíšte na ${site.email}.`,
  ];
  const foot = 'Správu ste nám poslali cez formulár na webe. Ak ste ju neposielali vy, tento e-mail ignorujte.';
  const subject = 'Prijali sme vašu správu';
  const text = [hello, '', ...lines, '', 'S pozdravom', 'NajBývanie', '', foot].join('\n');
  const html = `<!doctype html><html lang="sk"><body style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#16226B">
<p>${esc(hello)}</p>
<p>${esc(lines[0] as string)}</p>
<p>${esc(lines[1] as string)}</p>
<p>S pozdravom<br>NajBývanie</p>
<p style="font-size:16px;color:#555">${esc(foot)}</p>
</body></html>`;
  return { subject, text, html };
}

/** Odošle potvrdenie. Vráti true, keď e-mail odišiel. Nikdy nevyhodí. */
export async function sendLeadAck(row: { kind: string; name: string; email: string | null; gdpr: boolean }): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!apiKey || !url || !key || !row.email || !row.gdpr || !ACK_KINDS.includes(row.kind)) return false;
  if (!/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(row.email) || row.email.length > 254) return false;
  try {
    const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const since = new Date(Date.now() - 24 * 3_600_000).toISOString();
    const { count, error } = await db.from('leads').select('id', { count: 'exact', head: true }).ilike('email', row.email).gte('created_at', since);
    // Prvý dopyt z tejto adresy za 24 h (práve uložený) dostane potvrdenie, opakované nie. Pri chybe radšej neposielame.
    if (error || (count ?? 0) > 1) return false;
    const mail = buildLeadAck(row.name);
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: process.env.MAIL_FROM ?? 'Rozia <rozia@rozia.najbyvanie.sk>', to: [row.email], reply_to: site.email,
        subject: mail.subject, text: mail.text, html: mail.html,
      }),
      signal: AbortSignal.timeout(8000),
    });
    return res.ok;
  } catch {
    return false;
  }
}
