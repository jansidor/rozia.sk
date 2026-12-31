import { describe, expect, it } from 'vitest';
import { buildIssueDiscord } from '../lib/crm/discord';
import { buildIssueMail, cleanIssuePage, issueMessageProblem } from '../lib/crm/issue';

describe('Nahlásiť problém', () => {
  it('stránka je len cesta v CRM, inak úvod', () => {
    expect(cleanIssuePage('/crm/nabory/abc/')).toBe('/crm/nabory/abc/');
    expect(cleanIssuePage('https://evil.sk/')).toBe('/crm/');
    expect(cleanIssuePage('/crm/x?token=1')).toBe('/crm/');
    expect(cleanIssuePage(null)).toBe('/crm/');
  });
  it('text musí mať zmysluplnú dĺžku', () => {
    expect(issueMessageProblem('  ab ')).not.toBeNull();
    expect(issueMessageProblem('Nejde uložiť nábor')).toBeNull();
    expect(issueMessageProblem('x'.repeat(2001))).not.toBeNull();
  });
  it('e-mail escapuje text a nesie stránku', () => {
    const m = buildIssueMail({ who: 'Jana <b>', role: 'Maklér', page: '/crm/klienti/', message: '<script>x</script>' }, 'https://rozia.najbyvanie.sk/');
    expect(m.html).not.toContain('<script>');
    expect(m.text).toContain('https://rozia.najbyvanie.sk/crm/klienti/');
  });
  it('Discord správa nezmieňa nikoho a je pod limitom', () => {
    const w = buildIssueDiscord({ who: 'A', role: 'Maklér', page: '/crm/', message: '@everyone ' + 'x'.repeat(5000) }, 'https://rozia.najbyvanie.sk');
    expect(w.allowed_mentions.parse).toEqual([]);
    expect(w.content.length).toBeLessThanOrEqual(1900);
  });
});
