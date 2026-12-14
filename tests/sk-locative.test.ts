import { describe, expect, it } from 'vitest';
import { locativeSk } from '../lib/crm/sk-locative';

describe('obec v 6. páde', () => {
  it.each([
    ['Ružomberok', 'Ružomberku'], ['Liptovská Teplá', 'Liptovskej Teplej'], ['Poprad', 'Poprade'], ['Martin', 'Martine'],
    ['Žilina', 'Žiline'], ['Trnava', 'Trnave'], ['Čadca', 'Čadci'], ['Brezno', 'Brezne'], ['Zvolen', 'Zvolene'], ['Prešov', 'Prešove'],
    ['Banská Bystrica', 'Banskej Bystrici'], ['Košice', 'Košiciach'], ['Humenné', 'Humennom'], ['Liptovský Mikuláš', 'Liptovskom Mikuláše'],
    ['Nové Zámky', null], ['Kežmarok', 'Kežmarku'], ['Bratislava', 'Bratislave'], ['Nitra', 'Nitre'],
  ])('%s → %s', (n, v) => { expect(locativeSk(n)).toBe(v); });
  it('prázdne vstupy → null', () => { expect(locativeSk('')).toBeNull(); expect(locativeSk(null)).toBeNull(); });
});
