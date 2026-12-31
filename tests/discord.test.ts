import { describe, expect, it } from 'vitest';
import { buildIssueDiscord, buildMorningDiscord, caseLabel } from '../lib/crm/discord';

const base = 'https://rozia.najbyvanie.sk';

describe('Discord hlásenia', () => {
  it('správa o probléme neobsahuje voľný text a nezmieňa nikoho', () => {
    const w = buildIssueDiscord({ who: 'A', role: 'Maklér', page: '/crm/', message: 'Ján Novák 0905123456' } as never, base);
    expect(w.content).not.toMatch(/Novák|0905/);
    expect(w.content).toContain(`${base}/crm/hlasenia/`);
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

describe('postDiscord', () => {
  it('bez adresy nerobí nič, so zlou adresou vráti dôvod bez adresy', async () => {
    const { postDiscord } = await import('../lib/crm/discord');
    const old = process.env.ISSUE_WEBHOOK_URL;
    try {
      delete process.env.ISSUE_WEBHOOK_URL;
      expect(await postDiscord({ content: 'x', allowed_mentions: { parse: [] } })).toBeNull();
      process.env.ISSUE_WEBHOOK_URL = 'https://example.com/tajne';
      const r = await postDiscord({ content: 'x', allowed_mentions: { parse: [] } });
      expect(r).toBe('neplatná adresa webhooku');
      expect(String(r)).not.toContain('tajne');
    } finally {
      if (old === undefined) delete process.env.ISSUE_WEBHOOK_URL; else process.env.ISSUE_WEBHOOK_URL = old;
    }
  });
});
