import { describe, expect, it } from 'vitest';
import { parseCsv, rowsFromCsv } from '../lib/crm/client-import';

describe('import klientov z CSV', () => {
  it('rozpozná bodkočiarku, BOM a úvodzovky', () => {
    expect(parseCsv('\uFEFFMeno;Telefón\r\n"Novák; Ján";"0901 ""x"""\r\n')).toEqual([['Meno', 'Telefón'], ['Novák; Ján', '0901 "x"']]);
  });
  it('Meno + Priezvisko sa spojí, samotné Meno je celé meno', () => {
    const a = rowsFromCsv('Meno;Priezvisko;Telefón;E-mail\nJana;Nováková;0901 234 567;j@x.sk');
    expect(a.rows).toEqual([{ full_name: 'Jana Nováková', phone: '0901 234 567', email: 'j@x.sk', address: '' }]);
    const b = rowsFromCsv('Meno a priezvisko,Email\nPeter Kováč,p@x.sk');
    expect(b.rows?.[0]?.full_name).toBe('Peter Kováč');
  });
  it('chýbajúce stĺpce a limit dajú chybu', () => {
    expect(rowsFromCsv('Telefón\n0901').error).toMatch(/Meno/);
    expect(rowsFromCsv('Meno\nJana').error).toMatch(/Telefón/);
    expect(rowsFromCsv('Meno;E-mail\n').error).toMatch(/prázdny/);
    const big = 'Meno;E-mail\n' + Array.from({ length: 501 }, (_, i) => `A${i};a${i}@x.sk`).join('\n');
    expect(rowsFromCsv(big).error).toMatch(/500/);
  });
});
