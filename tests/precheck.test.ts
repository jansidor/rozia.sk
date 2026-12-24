import { describe, expect, it } from 'vitest';
import { contractCheck, sumShares, worstLevel, type PrecheckInput } from '../lib/crm/precheck';
import type { StoredLv } from '../lib/crm/lv';

const lv = (o: Partial<StoredLv> = {}): StoredLv => ({ lvNo: '1331', district: 'Ružomberok', municipality: 'Ružomberok', cadastralArea: 'Ružomberok', parcels: [], buildings: [], units: [], ownerCount: 2, ...o });
const base = (o: Partial<PrecheckInput> = {}): PrecheckInput => ({
  kind: 'byt',
  client: { name: 'Eva Vzorová', address: 'Hlavná 1, Ružomberok', birthDate: '1980-01-02', phone: '0900', email: null },
  mandate: { lvNo: '1331', parcelNo: null, areaM2: 60, price: 100000 },
  lv: lv(), lvSavedAt: '2026-12-20T10:00:00Z',
  owners: [{ share: '1/2', address: 'a', birthDate: '1980-01-02' }, { share: '1/2', address: 'b', birthDate: '1981-01-02' }],
  worksheet: { street: 'Hlavná', number: '1', area: null }, now: new Date('2026-12-24T10:00:00Z'), ...o,
});
const texts = (i: PrecheckInput, level?: string) => contractCheck(i).filter((x) => !level || x.level === level).map((x) => x.text).join('|');

describe('sumShares', () => {
  it('sčíta zlomky', () => { expect(sumShares(['1/2', '1/4', '1/4'])).toEqual([1, 1]); expect(sumShares(['1/3', '1/3'])).toEqual([2, 3]); });
  it('chýbajúci alebo zlý podiel → null', () => { expect(sumShares(['1/2', null])).toBeNull(); expect(sumShares(['1/0'])).toBeNull(); });
});

describe('kontrola pred podpisom', () => {
  it('úplné údaje: žiadna chyba, podiely dávajú celok', () => {
    const items = contractCheck(base());
    expect(items.some((x) => x.level === 'chyba')).toBe(false);
    expect(texts(base(), 'ok')).toContain('celok');
    expect(worstLevel(items)).toBe('pozor'); // ťarchy sa vždy pripomenú
  });
  it('podiely nedávajú celok', () => {
    expect(texts(base({ owners: [{ share: '1/2', address: 'a', birthDate: 'x' }, { share: '1/4', address: 'b', birthDate: 'x' }] }), 'chyba')).toContain('3/4');
  });
  it('počet vlastníkov sa líši od LV', () => {
    expect(texts(base({ owners: [{ share: '1/1', address: 'a', birthDate: 'x' }] }), 'chyba')).toContain('uložených 1');
    expect(texts(base({ owners: [] }), 'chyba')).toContain('2 vlastníkov');
  });
  it('starý LV', () => {
    expect(texts(base({ lvSavedAt: '2026-11-01T10:00:00Z' }), 'pozor')).toContain('starý 53 dní');
  });
  it('chýbajúci klient a údaje', () => {
    expect(texts(base({ client: { name: 'x', address: null, birthDate: null, phone: null, email: null } }), 'chyba')).toContain('adresa, dátum narodenia, telefón alebo e-mail');
    expect(texts(base({ mandate: { lvNo: null, parcelNo: null, areaM2: null, price: null }, lv: null, worksheet: { street: null, number: null, area: null } }), 'chyba')).toContain('číslo LV, cena, ulica a číslo (pracovný list), výmera bytu');
  });
  it('LV nenačítaný', () => { expect(texts(base({ lv: null, lvSavedAt: null, owners: [] }), 'pozor')).toContain('LV nie je načítaný'); });
});
