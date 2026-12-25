import { describe, expect, it } from 'vitest';
import { buildNameMasker, clientLabel } from '../lib/crm/client-names';

const mask = buildNameMasker([
  { full_name: 'Ing. Peter Novák', label: clientLabel('Dom Trnava') },
  { full_name: 'Jana Nováková', label: '[klient]' },
  { full_name: 'Ľubomír Hlavatý', label: clientLabel(null) },
]);

describe('maskovanie mien klientov pre AI', () => {
  it('nahradí priezvisko aj meno s priezviskom a skloňované tvary', () => {
    expect(mask('Zavolať Peter Novák ohľadom LV').text).toBe('Zavolať [klient: majiteľ, Dom Trnava] ohľadom LV');
    expect(mask('Zavolať Novákom').text).toBe('Zavolať [klient: majiteľ, Dom Trnava]');
    expect(mask('Zavolať Novákovi').text).toBe('Zavolať [klient]'); // sedí aj na Nováková: neutrálne označenie
    expect(mask('Poslať Novákom LV, Hlavatému zmluvu').text).toBe('Poslať [klient: majiteľ, Dom Trnava] LV, [klient] zmluvu');
    expect(mask('S pani Novákovou a Hlavatý Ľubomír').hits).toBe(2);
  });
  it('ženský tvar má vlastné označenie', () => {
    expect(mask('Nováková podpíše').text).toBe('[klient] podpíše');
  });
  it('bez mena nič nemení', () => {
    expect(mask('Obhliadka domu v Trnave o 14:00')).toEqual({ text: 'Obhliadka domu v Trnave o 14:00', hits: 0 });
    expect(mask('')).toEqual({ text: '', hits: 0 });
  });
  it('nezachytí meno, ktoré nie je klient, ani samotné krstné meno (známe obmedzenie)', () => {
    expect(mask('Zavolať Pavlovi Kováčovi').hits).toBe(0);
    expect(mask('Zavolať Peterovi').hits).toBe(0);
  });
  it('označenie nerozbije JSON', () => {
    expect(clientLabel('Dom "Trnava" [x]\\')).not.toMatch(/["\\\[]x/);
  });
});
