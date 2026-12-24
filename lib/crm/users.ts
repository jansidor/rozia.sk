/**
 * Zoznam Používatelia (admin): tabuľka ako v pôvodnom CRM. Čistá logika (riadky, filtre, odkazy), aby sa dala testovať.
 * ID typu U0001 je zobrazované poradie podľa dátumu vzniku účtu, nie uložený údaj.
 */
import { cleanSearch } from '@/lib/crm/listing';
import { ROLE_LABEL, isRole } from '@/lib/crm/nav';
import { commissionShare, levelShareInfo } from '@/lib/crm/commission';
import type { CareerStatus } from '@/lib/crm/career';

export const USER_PAGE_SIZES = [10, 25, 50, 100] as const;
export type UserStatus = 'aktivny' | 'nepritomny' | 'neaktivny' | 'vypnuty';
export const USER_STATUS_LABEL: Record<UserStatus, string> = { aktivny: 'Aktívny', nepritomny: 'Neprítomný', neaktivny: 'Neaktívny', vypnuty: 'Vypnutý' };

export interface UserFilters { pozicia: string; pobocka: string; stav: '' | UserStatus; q: string; n: number; p: number }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseUserFilters(sp: { pozicia?: string; pobocka?: string; stav?: string; q?: string; n?: string; p?: string }): UserFilters {
  const n = Number(sp.n);
  const p = Number(sp.p);
  return {
    pozicia: cleanSearch(sp.pozicia).slice(0, 80),
    pobocka: sp.pobocka && UUID.test(sp.pobocka) ? sp.pobocka : '',
    stav: sp.stav && sp.stav in USER_STATUS_LABEL ? (sp.stav as UserStatus) : '',
    q: cleanSearch(sp.q),
    n: (USER_PAGE_SIZES as readonly number[]).includes(n) ? n : 10,
    p: Number.isInteger(p) && p >= 1 && p <= 10_000 ? p : 1,
  };
}

export function usersHref(f: UserFilters, patch: Partial<UserFilters> = {}, base = '/crm/tim/'): string {
  const x = { ...f, ...patch };
  const q = new URLSearchParams();
  if (x.pozicia) q.set('pozicia', x.pozicia);
  if (x.pobocka) q.set('pobocka', x.pobocka);
  if (x.stav) q.set('stav', x.stav);
  if (x.q) q.set('q', x.q);
  if (x.n !== 10) q.set('n', String(x.n));
  if (x.p !== 1) q.set('p', String(x.p));
  const s = q.toString();
  return s ? `${base}?${s}` : base;
}

export interface StaffRaw { id: string; full_name: string; email: string; role: string; branch_id: string | null; availability: string; away_until: string | null; active: boolean; created_at: string }
export interface ProfileRaw {
  staff_id: string; phone: string | null; billing_name: string | null; photo_path: string | null; position: string | null;
  supervisor_id: string | null; commission_pct: number | null; is_manager: boolean;
}

export interface UserRow {
  id: string; code: string; name: string; email: string; phone: string | null; company: string | null; role: string; roleLabel: string;
  branchId: string | null; position: string; status: UserStatus; isAdmin: boolean; isManager: boolean; photoPath: string | null;
  /** Platné percento: ručné (karta), podľa kariérnej úrovne, inak záložné pásmo 60/70 %. Pre makléra aj admina s úrovňou, pre iné roly null. */
  level: { pct: number; manual: boolean; name?: string | null } | null;
}

export const userCode = (rank: number): string => `U${String(rank).padStart(4, '0')}`;

export const userStatus = (s: Pick<StaffRaw, 'active' | 'availability'>): UserStatus =>
  !s.active ? 'vypnuty' : s.availability === 'away' ? 'nepritomny' : s.availability === 'inactive' ? 'neaktivny' : 'aktivny';

function userLevel(role: string, manual: number | null, career: CareerStatus | null, gci: number): UserRow['level'] {
  if (role !== 'broker' && role !== 'admin') return null;
  const info = levelShareInfo(career, manual, commissionShare(gci));
  if (info.source === 'manual') return { pct: Math.round(info.share * 100), manual: true };
  if (info.source === 'level') return { pct: Math.round(info.share * 100), manual: false, name: career?.level_name ?? null };
  return role === 'broker' ? { pct: Math.round(info.share * 100), manual: false } : null;
}

/** gci12m: hrubá provízia makléra za posledných 365 dní (id → suma). */
export function buildUserRows(staff: StaffRaw[], profiles: ProfileRaw[], gci12m: Map<string, number>, careers: Map<string, CareerStatus | null> = new Map()): UserRow[] {
  const prof = new Map(profiles.map((p) => [p.staff_id, p]));
  const order = [...staff].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  const rank = new Map(order.map((s, i) => [s.id, i + 1]));
  return staff.map<UserRow>((s) => {
    const p = prof.get(s.id);
    const roleLabel = isRole(s.role) ? ROLE_LABEL[s.role] : s.role;
    const manual = p?.commission_pct != null ? Number(p.commission_pct) : null;
    return {
      id: s.id, code: userCode(rank.get(s.id) ?? 0), name: s.full_name, email: s.email, phone: p?.phone ?? null, company: p?.billing_name ?? null,
      role: s.role, roleLabel, branchId: s.branch_id, position: p?.position || roleLabel, status: userStatus(s), isAdmin: s.role === 'admin',
      isManager: Boolean(p?.is_manager), photoPath: p?.photo_path ?? null,
      level: userLevel(s.role, manual, careers.get(s.id) ?? null, gci12m.get(s.id) ?? 0),
    };
  }).sort((a, b) => a.code.localeCompare(b.code));
}

export function filterUsers(rows: UserRow[], f: Pick<UserFilters, 'pozicia' | 'pobocka' | 'stav' | 'q'>): UserRow[] {
  const q = f.q.toLowerCase();
  return rows.filter((r) => (!f.pozicia || r.position === f.pozicia) && (!f.pobocka || r.branchId === f.pobocka) && (!f.stav || r.status === f.stav)
    && (!q || [r.name, r.email, r.phone ?? '', r.company ?? '', r.code].some((v) => v.toLowerCase().includes(q))));
}
