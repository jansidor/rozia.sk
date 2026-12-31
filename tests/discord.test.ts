import { describe, expect, it } from 'vitest';
import { buildIssueDiscord, buildMorningDiscord, caseLabel, scrubPersonalData } from '../lib/crm/discord';

const base = 'https://rozia.najbyvanie.sk';

describe('Discord hlásenia', () => {
  it('z voľného textu odstráni e-mail, telefón, rodné číslo a IBAN', () => {
    const t = scrubPersonalData('Klient jan@novak.sk volal na +421 905 123 456, RČ 800101/1234, SK31 1200 0000 1987 4263 7541');
    expect(t).not.toMatch(/novak|905|123 456|800101|1987/);
    expect(t).toContain('[e-mail]');
    expect(t).toContain('[IBAN]');
  });
  it('bežné čísla (R0012, 3 izby) ostanú', () => {
    expect(scrubPersonalData('R0012 nejde tlačidlo, 3 izby')).toBe('R0012 nejde tlačidlo, 3 izby');
  });
  it('správa o probléme čistí text a nezmieňa nikoho', () => {
    const w = buildIssueDiscord({ who: 'A', role: 'Maklér', page: '/crm/', message: '@everyone tel 0905123456' }, base);
    expect(w.content).not.toContain('0905123456');
    expect(w.allowed_mentions.parse).toEqual([]);
  });
  it('ranný súhrn: prázdny deň sa neposiela, inak len čísla a odkazy', () => {
    expect(buildMorningDiscord({ visits: 0, deadlines: [], unowned: 0 }, '2027-01-04', base)).toBeNull();
    const p = buildMorningDiscord({ visits: 2, deadlines: [{ kind: 'rezervacia', due: '2027-01-05', case_no: 12 }], unowned: 3 }, '2027-01-04', base)!;
    expect(p.content).toContain('Obhliadky dnes: 2');
    expect(p.content).toContain('R0012: rezervácia do 05. 01. 2027');
    expect(p.content).toContain('bez majiteľa: 3');
    expect(caseLabel(null)).toBe('bez čísla');
  });
});
