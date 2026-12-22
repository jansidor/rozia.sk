/**
 * E-mail klientovi s výberom ponúk (párovanie dopytov s ponukou). Posiela ho Rozia v mene makléra, odpoveď ide maklérovi.
 * Resend HTTP API ako ostatné e-maily. Bez kľúča sa nič neodošle. V texte je len to, čo je v inzeráte: názov, obec, plocha, cena a odkaz.
 */
export interface OfferMailItem { title: string; locality: string | null; price: number | null; price_on_request: boolean; area_m2: number | null; rooms: number | null; url: string | null }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const clean = (s: string) => s.replace(/[\r\n<>]/g, ' ').trim();
const money = (n: number) => `${new Intl.NumberFormat('sk-SK', { maximumFractionDigits: 0 }).format(n).replace(/[\u00a0\u202f]/g, ' ')} €`;

/** Odkaz len na https, inak sa odkaz do e-mailu nedá. */
export const safeUrl = (u: string | null): string | null => (u && /^https:\/\/[^\s<>"]+$/.test(u) ? u : null);

export function offerLine(o: OfferMailItem): string {
  const price = o.price_on_request || o.price === null ? 'cena dohodou' : money(o.price);
  const parts = [o.locality ? clean(o.locality) : null, o.area_m2 ? `${o.area_m2} m²` : null, o.rooms ? `${o.rooms} izby` : null, price].filter(Boolean);
  return `${clean(o.title)} (${parts.join(', ')})`;
}

export function buildOfferMail(clientName: string, brokerName: string, offers: OfferMailItem[]): { subject: string; text: string; html: string } {
  const n = clean(clientName);
  const hello = n && n.length <= 60 ? `Dobrý deň, ${n},` : 'Dobrý deň,';
  const broker = clean(brokerName).slice(0, 60) || 'Váš maklér';
  const intro = 'vybral som pre vás ponuky, ktoré zodpovedajú tomu, čo hľadáte:';
  const outro = 'Ak vás niektorá zaujme, odpovedzte na tento e-mail a dohodneme obhliadku.';
  const subject = offers.length === 1 ? 'Ponuka podľa vašich požiadaviek' : `Ponuky podľa vašich požiadaviek (${offers.length})`;
  const text = [hello, '', intro, '', ...offers.map((o) => `- ${offerLine(o)}${safeUrl(o.url) ? `\n  ${safeUrl(o.url)}` : ''}`), '', outro, '', 'S pozdravom', broker, 'Rozia'].join('\n');
  const li = offers.map((o) => { const u = safeUrl(o.url); return `<li>${u ? `<a href="${esc(u)}">${esc(offerLine(o))}</a>` : esc(offerLine(o))}</li>`; }).join('\n');
  const html = `<!doctype html><html lang="sk"><body style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#16226B">
<p>${esc(hello)}</p>
<p>${esc(intro)}</p>
<ul>
${li}
</ul>
<p>${esc(outro)}</p>
<p>S pozdravom<br>${esc(broker)}<br>Rozia</p>
</body></html>`;
  return { subject, text, html };
}

/** Odošle výber. Vráti true, keď e-mail odišiel. Nikdy nevyhodí. */
export async function sendOfferMail(to: string, replyTo: string, clientName: string, brokerName: string, offers: OfferMailItem[]): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY;
  const okMail = (e: string) => /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(e) && e.length <= 254;
  if (!apiKey || offers.length === 0 || offers.length > 10 || !okMail(to) || !okMail(replyTo)) return false;
  try {
    const mail = buildOfferMail(clientName, brokerName, offers);
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: process.env.MAIL_FROM ?? 'Rozia <rozia@rozia.najbyvanie.sk>', to: [to], reply_to: replyTo, subject: mail.subject, text: mail.text, html: mail.html }),
      signal: AbortSignal.timeout(8000),
    });
    return res.ok;
  } catch {
    return false;
  }
}
