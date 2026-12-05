import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LEDGER_KIND_LABEL, csvCell, ledgerTotals, signedEur, toCsv } from '../lib/crm/ledger';
import { navFor, sidebarFor } from '../lib/crm/nav';

describe('denník pohybov', () => {
  it('súčty a zostatok = nárok − vyplatené', () => {
    const t = ledgerTotals([
      { gross: 6000, broker: 3600, company: 2400, payout: 0 },
      { gross: 0, broker: 600, company: -600, payout: 0 },
      { gross: 0, broker: 0, company: 0, payout: 4200 },
      { gross: -0.1, broker: -0.06, company: -0.04, payout: 0 },
    ]);
    expect(t).toEqual({ count: 4, gross: 5999.9, broker: 4199.94, company: 1799.96, payout: 4200, balance: -0.06 });
  });
  it('suma so znamienkom', () => {
    expect(signedEur(0)).toBe('–');
    expect(signedEur(1200).startsWith('+1')).toBe(true);
    expect(signedEur(-600.5).startsWith('−600,50')).toBe(true);
  });
  it('CSV: bodkočiarka, desatinná čiarka, úvodzovky, ochrana pred vzorcami', () => {
    expect(csvCell(1234.5)).toBe('1234,5');
    expect(csvCell('a;b')).toBe('"a;b"');
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('-5')).toBe("'-5");
    expect(csvCell(null)).toBe('');
    expect(toCsv(['A', 'B'], [[1, 'x']])).toBe('﻿A;B\r\n1;x\r\n');
  });
  it('druhy pohybov sedia s migráciou 0020', () => {
    const sql = readFileSync('supabase/migrations/0020_commission_ledger.sql', 'utf8');
    const m = /kind in \(([^)]+)\)/.exec(sql)!;
    expect(m[1]!.split(',').map((s) => s.trim().replace(/'/g, '')).sort()).toEqual(Object.keys(LEDGER_KIND_LABEL).sort());
  });
  it('v menu má maklér aj admin, Financie nie', () => {
    expect(navFor('broker').some((i) => i.href === '/crm/dennik/')).toBe(true);
    expect(navFor('admin').some((i) => i.href === '/crm/dennik/')).toBe(true);
    expect(navFor('finance').some((i) => i.href === '/crm/dennik/')).toBe(false);
    expect(sidebarFor('admin').flatMap((g) => g.items).find((i) => i.label === 'Denník pohybov')?.href).toBe('/crm/dennik/');
  });
});
