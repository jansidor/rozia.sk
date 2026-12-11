import { describe, expect, it } from 'vitest';
import { parseStaffCsv, planStaff, setPasswordLink } from '../scripts/lib/staff-accounts.mjs';

const CSV = [
  'Meno;E-mail;Pobočka;Rola',
  'Ján Vzorový;JAN@Example.sk ;Ružomberok;Admin',
  'Eva Skúšobná;eva@example.sk;Martin;makler',
  'Fiktívna Finančníčka;;;Financie',
  'Peter Bez Pobočky;peter@example.sk;;maklér',
].join('\n');

describe('parseStaffCsv', () => {
  it('normalizuje e-mail a rolu, riadok bez e-mailu preskočí, makléra bez pobočky odmietne', () => {
    const { rows, errors, skipped } = parseStaffCsv(CSV);
    expect(rows).toEqual([
      { line: 2, name: 'Ján Vzorový', email: 'jan@example.sk', role: 'admin', branch: 'Ružomberok' },
      { line: 3, name: 'Eva Skúšobná', email: 'eva@example.sk', role: 'broker', branch: 'Martin' },
    ]);
    expect(skipped).toEqual([{ line: 4, name: 'Fiktívna Finančníčka', reason: 'chýba e-mail' }]);
    expect(errors).toEqual(['Riadok 5: maklér musí mať pobočku']);
  });
  it('odhalí duplicitu, neznámu rolu a chýbajúce stĺpce', () => {
    expect(parseStaffCsv('meno,email,pobocka,rola\nA,a@x.sk,R,makler\nB,A@x.sk,R,makler\nC,c@x.sk,R,sef').errors)
      .toEqual(['Riadok 3: e-mail je v zozname dvakrát', 'Riadok 4: neznáma rola „sef“ (maklér, admin, financie, právnik)']);
    expect(parseStaffCsv('meno,email\nA,a@x.sk').errors[0]).toMatch(/Chýbajú stĺpce: role/);
  });
});

describe('planStaff', () => {
  const branches = new Map([['ruzomberok', 'b-rk'], ['martin', 'b-mt']]);
  const rows = parseStaffCsv('meno,email,pobocka,rola\nA,a@x.sk,Ružomberok,makler\nB,b@x.sk,Ružomberok,makler\nC,c@x.sk,Martin,admin\nD,d@x.sk,Martin,makler\nE,e@x.sk,Žilina,makler').rows;
  it('je idempotentný a nič neprepisuje', () => {
    const plan = planStaff(rows, {
      users: new Map([['b@x.sk', 'u-b'], ['c@x.sk', 'u-c'], ['d@x.sk', 'u-d']]),
      staff: new Map([['u-c', { role: 'broker', branch_id: 'b-mt', active: true }], ['u-d', { role: 'broker', branch_id: 'b-mt', active: true }]]),
      branches,
    });
    expect(plan.map((p) => p.action)).toEqual(['create', 'add-staff', 'differs', 'ok', 'error']);
    expect(plan[0].branchId).toBe('b-rk');
    expect(plan[2].reason).toMatch(/rola maklér → admin/);
    expect(plan[4].reason).toMatch(/Žilina/);
  });
});

it('odkaz na nastavenie hesla vedie na potvrdzovaciu stránku CRM', () => {
  expect(setPasswordLink('https://rozia-sk.vercel.app/', 'pkce_abc123', 'invite'))
    .toBe('https://rozia-sk.vercel.app/crm/auth/confirm/?token_hash=pkce_abc123&type=invite');
});

describe('rola právnik', () => {
  it('právnik nepotrebuje pobočku a rozpozná sa po slovensky aj anglicky', () => {
    const { rows, errors } = parseStaffCsv('meno,email,pobocka,rola\nP Právnik,p@x.sk,,právnik\nQ Právnik,q@x.sk,,lawyer\nR,r@x.sk,,pravnik');
    expect(errors).toEqual([]);
    expect(rows.map((r) => r.role)).toEqual(['lawyer', 'lawyer', 'lawyer']);
  });
});
