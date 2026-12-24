// Spárovanie klientov zo zálohy ORIGINÁLNEHO starého CRM s klientmi, ktorí už sú v Rozii (z kópie crm2).
// POZOR: crm2 má záznamy prečíslované (rovnaké id = iný človek), preto sa id medzi crm2 a originálom NIKDY nepárujú.
// Totožnosť sa určuje podľa normalizovaného telefónu a e-mailu. Rozia sa dá porovnať aj len podľa skrátených odtlačkov
// (prvých 8 znakov SHA-256), aby sa osobné údaje nemuseli presúvať.
import { createHash } from 'node:crypto';

export const shortHash = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex').slice(0, 8);

/**
 * @param originals záznamy z analyzeClients: { source_id, phone, email, owner_email }
 * @param rozia riadky Rozie: { source, source_id, owner, ph, eh } (ph/eh = shortHash normalizovaného telefónu/e-mailu alebo '-')
 * @returns { rows: [{ id, kind: 'nový'|'v Rozii'|'viac zhôd', rozia?, same_owner? }], stats }
 */
export function matchClients(originals, rozia) {
  const byPh = new Map(); const byEh = new Map();
  for (const r of rozia) {
    if (r.ph && r.ph !== '-') byPh.set(r.ph, [...(byPh.get(r.ph) ?? []), r]);
    if (r.eh && r.eh !== '-') byEh.set(r.eh, [...(byEh.get(r.eh) ?? []), r]);
  }
  const rows = [];
  const stats = { total: originals.length, nový: 0, 'v Rozii': 0, 'viac zhôd': 0, owner_same: 0, owner_differs: 0 };
  for (const o of originals) {
    const hits = new Map();
    if (o.phone) for (const r of byPh.get(shortHash(o.phone)) ?? []) hits.set(`${r.source}:${r.source_id}`, r);
    if (o.email) for (const r of byEh.get(shortHash(o.email)) ?? []) hits.set(`${r.source}:${r.source_id}`, r);
    if (hits.size === 0) { stats.nový += 1; rows.push({ id: o.source_id, kind: 'nový' }); continue; }
    if (hits.size > 1) { stats['viac zhôd'] += 1; rows.push({ id: o.source_id, kind: 'viac zhôd', rozia: [...hits.keys()] }); continue; }
    const [key, r] = [...hits.entries()][0];
    const sameOwner = (o.owner_email ?? '').split('@')[0] === (r.owner ?? '');
    stats['v Rozii'] += 1; stats[sameOwner ? 'owner_same' : 'owner_differs'] += 1;
    rows.push({ id: o.source_id, kind: 'v Rozii', rozia: key, same_owner: sameOwner });
  }
  return { rows, stats };
}
