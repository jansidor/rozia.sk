// Čisté funkcie pre hromadné vytvorenie účtov tímu (scripts/create-staff.mjs). Bez prístupu k databáze, bez vedľajších účinkov.
// Vstup: CSV so stĺpcami meno, email, pobocka, rola. Výstup: plán (čo sa vytvorí, čo už existuje, čo sa preskočí a prečo).
import { parseCsv } from './najbyvanie-clients.mjs';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ROLE_ALIASES = {
  makler: 'broker', 'maklér': 'broker', broker: 'broker',
  admin: 'admin',
  financie: 'finance', finance: 'finance', 'finančná': 'finance', financna: 'finance',
  pravnik: 'lawyer', 'právnik': 'lawyer', lawyer: 'lawyer',
};
const COLUMN_ALIASES = { meno: 'name', name: 'name', email: 'email', 'e-mail': 'email', pobocka: 'branch', 'pobočka': 'branch', branch: 'branch', rola: 'role', role: 'role' };
export const ROLE_SK = { broker: 'maklér', admin: 'admin', finance: 'financie', lawyer: 'právnik' };

export const normalizeEmail = (v) => String(v ?? '').trim().toLowerCase();
const fold = (v) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

/** Načíta CSV. Riadok bez e-mailu je „preskočený“ (napr. kolegyňa, ktorej e-mail ešte nemáme), nie chyba. */
export function parseStaffCsv(text) {
  const { columns, rows } = parseCsv(text);
  const map = Object.fromEntries(columns.map((c) => [c, COLUMN_ALIASES[c] ?? COLUMN_ALIASES[fold(c)]]));
  const missing = ['name', 'email', 'role'].filter((k) => !Object.values(map).includes(k));
  if (missing.length > 0) return { rows: [], errors: [`Chýbajú stĺpce: ${missing.join(', ')} (očakávané: meno, email, pobocka, rola)`], skipped: [] };
  const errors = [];
  const skipped = [];
  const out = [];
  const seen = new Set();
  rows.forEach((raw, i) => {
    const line = i + 2;
    const r = {};
    for (const [col, val] of Object.entries(raw)) if (map[col]) r[map[col]] = String(val ?? '').trim();
    const name = r.name ?? '';
    const email = normalizeEmail(r.email);
    const role = ROLE_ALIASES[fold(r.role)] ?? ROLE_ALIASES[String(r.role ?? '').trim().toLowerCase()];
    const branch = r.branch ?? '';
    if (!name && !email) return;
    if (!email) { skipped.push({ line, name, reason: 'chýba e-mail' }); return; }
    if (!EMAIL.test(email) || email.length > 254) { errors.push(`Riadok ${line}: neplatný e-mail`); return; }
    if (!name || name.length > 120) { errors.push(`Riadok ${line}: chýba meno alebo je dlhšie ako 120 znakov`); return; }
    if (!role) { errors.push(`Riadok ${line}: neznáma rola „${r.role ?? ''}“ (maklér, admin, financie, právnik)`); return; }
    if (role === 'broker' && !branch) { errors.push(`Riadok ${line}: maklér musí mať pobočku`); return; }
    if (seen.has(email)) { errors.push(`Riadok ${line}: e-mail je v zozname dvakrát`); return; }
    seen.add(email);
    out.push({ line, name, email, role, branch });
  });
  return { rows: out, errors, skipped };
}

/**
 * Plán zmien. users: Map e-mail → id účtu v auth.users; staff: Map id → { role, branch_id, full_name, active };
 * branches: Map názov pobočky (malými písmenami) → id. Nič sa neprepisuje: existujúci zamestnanec s inou rolou
 * či pobočkou sa len nahlási („líši sa“), zmenu urobí admin v CRM na stránke Tím.
 */
export function planStaff(rows, { users, staff, branches }) {
  const branchId = (name) => (name ? branches.get(fold(name)) ?? branches.get(name.toLowerCase()) ?? null : null);
  return rows.map((r) => {
    const bId = branchId(r.branch);
    if (r.branch && !bId) return { ...r, action: 'error', reason: `pobočka „${r.branch}“ neexistuje` };
    const userId = users.get(r.email) ?? null;
    const s = userId ? staff.get(userId) : null;
    if (!userId) return { ...r, branchId: bId, action: 'create', reason: 'nový účet a zamestnanec' };
    if (!s) return { ...r, branchId: bId, userId, action: 'add-staff', reason: 'účet existuje, chýba v tíme' };
    const diffs = [];
    if (s.role !== r.role) diffs.push(`rola ${ROLE_SK[s.role] ?? s.role} → ${ROLE_SK[r.role]}`);
    if ((s.branch_id ?? null) !== bId) diffs.push('pobočka');
    if (!s.active) diffs.push('účet je deaktivovaný');
    if (diffs.length > 0) return { ...r, branchId: bId, userId, action: 'differs', reason: `existuje, líši sa: ${diffs.join(', ')} (zmeňte v CRM → Tím)` };
    return { ...r, branchId: bId, userId, action: 'ok', reason: 'už existuje' };
  });
}

/** Odkaz na nastavenie hesla do CRM (stránka /crm/auth/confirm/ overí kód až po kliknutí). */
export const setPasswordLink = (site, tokenHash, type) =>
  `${String(site).replace(/\/$/, '')}/crm/auth/confirm/?${new URLSearchParams({ token_hash: tokenHash, type }).toString()}`;
