import { createClient } from '@supabase/supabase-js';
import { fetchAll } from './fetch-all';
import { URGENCY_LABEL, daysPhrase, daysUntil, deadlineTitle, urgencyOf, type DeadlineKind, type UrgencyKey } from './deadlines';
import { addDaysIso } from './tasks';

/**
 * Denný e-mail makléra s lehotami jeho aktívnych náborov (rezervácie, zmluvy), ktoré sú po termíne (najviac 14 dní späť) alebo do 3 dní.
 * Cieľom je, aby koniec rezervácie alebo zmluvy neprešiel bez povšimnutia. Posiela sa len tomu, kto nejakú lehotu má.
 * Adresy sú z tabuľky staff (aktívne účty), nikdy nie pevne v kóde. Žiadne osobné údaje klienta v texte nie sú, len názov náboru a druh lehoty.
 */

export interface DigestItem { mandateId: string; mandateTitle: string; kind: DeadlineKind; label: string | null; due: string }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Lehoty, ktoré patria do e-mailu: po termíne do 14 dní späť, dnes a najbližšie 3 dni. */
export const inDigest = (due: string, today: string): boolean => {
  const d = daysUntil(due, today);
  return d >= -14 && d <= 3;
};

export function buildDeadlineDigest(items: DigestItem[], today: string, base: string): { subject: string; text: string; html: string } | null {
  const list = items.filter((i) => inDigest(i.due, today)).sort((a, b) => a.due.localeCompare(b.due) || a.mandateTitle.localeCompare(b.mandateTitle, 'sk'));
  if (list.length === 0) return null;
  const root = base.replace(/\/+$/, '');
  const line = (i: DigestItem) => `${deadlineTitle(i, i.mandateTitle)} (${daysPhrase(daysUntil(i.due, today))})`;
  const link = (i: DigestItem) => `${root}/crm/nabory/${i.mandateId}/`;
  const overdue = list.filter((i) => urgencyOf(i.due, today) === ('po_termine' as UrgencyKey)).length;
  const subject = (overdue > 0 ? `Rozia: ${overdue} lehota po termíne, ${list.length} celkom` : `Rozia: ${list.length} ${list.length === 1 ? 'lehota' : list.length < 5 ? 'lehoty' : 'lehôt'} v najbližších dňoch`).slice(0, 150);
  const text = ['Lehoty vašich náborov, ktoré treba pohnúť:', '', ...list.map((i) => `- ${line(i)}\n  ${link(i)}`), '', `Všetky termíny: ${root}/crm/terminy/`].join('\n');
  const html = `<!doctype html><html lang="sk"><body style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#16226B">
<p><strong>Lehoty vašich náborov, ktoré treba pohnúť:</strong></p>
<ul style="padding-left:20px">
${list.map((i) => `<li style="margin-bottom:8px"><a href="${esc(link(i))}" style="color:#16226B">${esc(deadlineTitle(i, i.mandateTitle))}</a> <span style="color:${urgencyOf(i.due, today) === 'po_termine' ? '#B00020' : '#555'}">(${esc(daysPhrase(daysUntil(i.due, today)))}, ${esc(URGENCY_LABEL[urgencyOf(i.due, today)])})</span></li>`).join('\n')}
</ul>
<p><a href="${esc(`${root}/crm/terminy/`)}" style="display:inline-block;padding:12px 20px;background:#16226B;color:#fff;border-radius:8px;text-decoration:none">Všetky termíny v Rozii</a></p>
</body></html>`;
  return { subject, text, html };
}

interface Row { kind: DeadlineKind; label: string | null; due_date: string; mandate_id: string; mandates: { title: string; broker_id: string } | { title: string; broker_id: string }[] | null }

/** Pošle denné upozornenia maklérom. Makléri v `skip` (už dostali ranný prehľad do telefónu) e-mail nedostanú. Vráti počty (bez osobných údajov). Bez RESEND_API_KEY nič neodošle. */
export async function sendDeadlineDigests(today: string, skip: ReadonlySet<string> = new Set()): Promise<{ brokers: number; sent: number }> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const apiKey = process.env.RESEND_API_KEY;
  if (!url || !key) throw new Error('not configured');
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await fetchAll(() => db.from('mandate_deadlines').select('kind, label, due_date, mandate_id, mandates!inner(title, broker_id, status)')
    .eq('mandates.status', 'aktivny').lt('due_date', addDaysIso(today, 4)).gte('due_date', addDaysIso(today, -14)).order('id'));
  if (error) throw new Error(error.message);
  const byBroker = new Map<string, DigestItem[]>();
  for (const r of (data ?? []) as unknown as Row[]) {
    const m = Array.isArray(r.mandates) ? r.mandates[0] : r.mandates;
    if (!m) continue;
    byBroker.set(m.broker_id, [...(byBroker.get(m.broker_id) ?? []), { mandateId: r.mandate_id, mandateTitle: m.title, kind: r.kind, label: r.label, due: r.due_date }]);
  }
  if (byBroker.size === 0 || !apiKey) return { brokers: byBroker.size, sent: 0 };
  const { data: staff, error: staffError } = await db.from('staff').select('id, email').in('id', [...byBroker.keys()]).eq('active', true);
  if (staffError) throw new Error(staffError.message);
  const base = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://rozia.najbyvanie.sk';
  const from = process.env.MAIL_FROM ?? 'Rozia <rozia@rozia.najbyvanie.sk>';
  let sent = 0;
  for (const s of (staff ?? []) as { id: string; email: string }[]) {
    if (skip.has(s.id) || !/^[^\s@]+@[^\s@]+$/.test(s.email)) continue;
    const mail = buildDeadlineDigest(byBroker.get(s.id) ?? [], today, base);
    if (!mail) continue;
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      // Opakované spustenie cronu v ten istý deň nepošle e-mail druhýkrát (Resend drží kľúč 24 hodín).
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': `deadline-digest/${today}/${s.id}` },
      body: JSON.stringify({ from, to: [s.email], subject: mail.subject, text: mail.text, html: mail.html }),
      signal: AbortSignal.timeout(8000),
    }).catch(() => null);
    if (res?.ok) sent += 1;
  }
  return { brokers: byBroker.size, sent };
}
