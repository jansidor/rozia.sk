import { describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { CHUNK, buildExport, csvCell, toCsv, type Fetcher, type Row } from '../lib/crm/export';

describe('export makléra', () => {
  it('CSV: úvodzovky, zalomenia, polia a ochrana pred vzorcami', () => {
    expect(csvCell('a;b')).toBe('"a;b"');
    expect(csvCell('x"y')).toBe('"x""y"');
    expect(csvCell(['a', 'b'])).toBe('a | b');
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(csvCell('-5')).toBe('-5');
    expect(csvCell(null)).toBe('');
    expect(toCsv([{ a: 1 }, { a: 2, b: 'x' }])).toBe('\uFEFFa;b\r\n1;\r\n2;x\r\n');
  });

  it('ZIP: len dáta makléra, väzby cez jeho klientov a obchody, dávkovanie', async () => {
    const calls: [string, string, string[]][] = [];
    const clients: Row[] = Array.from({ length: CHUNK + 5 }, (_, i) => ({ id: `c${i}`, full_name: `Klient ${i}` }));
    const fetchRows: Fetcher = async (table, by, values) => {
      calls.push([table, by, values]);
      if (table === 'clients') return clients;
      if (table === 'mandates') return [{ id: 'm1', title: 'Byt' }];
      if (table === 'client_notes') return values.includes('c0') ? [{ id: 'n1', body: 'Poznámka' }] : [];
      return [];
    };
    const zip = unzipSync(await buildExport('me1', 'Ján', new Date('2026-12-22T10:00:00Z'), fetchRows));
    expect(Object.keys(zip)).toContain('PRECITAJ.txt');
    expect(strFromU8(zip['klienti.csv']!)).toContain('Klient 3');
    expect(strFromU8(zip['poznamky-klientov.csv']!)).toContain('Poznámka');
    expect(strFromU8(zip['ulohy.csv']!)).toContain('Žiadne záznamy');
    expect(strFromU8(zip['PRECITAJ.txt']!)).toContain(`Klienti (${CHUNK + 5})`);
    expect(calls.filter((c) => c[0] === 'client_notes')).toHaveLength(2);
    expect(calls.find((c) => c[0] === 'clients')).toEqual(['clients', 'owner_id', ['me1']]);
    expect(calls.find((c) => c[0] === 'mandate_deadlines')?.[2]).toEqual(['m1']);
  });
});
