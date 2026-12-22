import { describe, expect, it } from 'vitest';
import { waitInfo } from '../lib/crm/waiting';

const now = new Date('2026-12-22T12:00:00Z');
const ago = (min: number) => new Date(now.getTime() - min * 60_000).toISOString();

describe('čakanie nepridelených dopytov', () => {
  it('text a úroveň podľa času', () => {
    expect(waitInfo(ago(0), now)).toEqual({ label: 'práve prišlo', level: 'ok' });
    expect(waitInfo(ago(12), now)).toEqual({ label: 'čaká 12 min', level: 'ok' });
    expect(waitInfo(ago(30), now)?.level).toBe('warn');
    expect(waitInfo(ago(90), now)).toEqual({ label: 'čaká 1 h', level: 'warn' });
    expect(waitInfo(ago(240), now)?.level).toBe('late');
    expect(waitInfo(ago(60 * 24 * 2), now)).toEqual({ label: 'čaká 2 dni', level: 'late' });
    expect(waitInfo(ago(60 * 24 * 6), now)?.label).toBe('čaká 6 dní');
  });
  it('bez dátumu alebo s nezmyslom nič', () => {
    expect(waitInfo(null, now)).toBeNull();
    expect(waitInfo('nie je dátum', now)).toBeNull();
  });
  it('budúci čas neposunie do záporných', () => {
    expect(waitInfo(ago(-5), now)?.label).toBe('práve prišlo');
  });
});
