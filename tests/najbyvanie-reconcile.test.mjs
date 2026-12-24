import { describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseCsv } from '../scripts/lib/najbyvanie-clients.mjs';
import { classify, clientReason, compare, isClean, NO_BROKER } from '../scripts/lib/najbyvanie-reconcile.mjs';

const FIX = join(import.meta.dirname, 'fixtures', 'crm2');
const run = (rozia) => {
  const d = mkdtempSync(join(tmpdir(), 'rec-'));
  const f = join(d, 'rozia-ids.csv');
  writeFileSync(f, rozia);
  return spawnSync('node', [join(import.meta.dirname, '..', 'scripts', 'porovnanie-crm2.mjs'), '--dir', FIX, '--rozia', f, '--list-ids'], { encoding: 'utf8' });
};

describe('porovnanie so starým CRM', () => {
  const users = parseCsv('id,email,deleted\n2,a@x.invalid,0\n3,b@x.invalid,0\n5,stary@x.invalid,1');
  const rows = parseCsv('id,agent_id,name,surname,deleted,canceled\n1,2,A,B,0,0\n2,2,C,D,1,0\n3,3,E,F,0,0\n4,5,G,H,0,0\n5,0,I,J,0,1').rows;

  it('počíta podľa makléra a pomenuje dôvody', () => {
    const m = classify(rows, new Set(['1', '3', '4']), users, clientReason);
    expect(m.get('a@x.invalid')).toMatchObject({ total: 2, expected: 1, skipped: { 'zmazaný v starom CRM': 1 } });
    expect(m.get(NO_BROKER).total).toBe(2); // zmazaný maklér aj bez makléra
    expect(m.get(NO_BROKER).skipped).toEqual({ 'zrušený v starom CRM': 1 });
  });

  it('nájde chýbajúci záznam, záznam navyše a iného makléra', () => {
    const m = classify(rows, new Set(['1', '3', '4']), users, clientReason);
    const rozia = [
      { entity: 'clients', source_id: '3', broker_email: 'a@x.invalid' }, // iný maklér
      { entity: 'clients', source_id: '4', broker_email: '' },
      { entity: 'clients', source_id: '99', broker_email: 'b@x.invalid' }, // navyše
    ];
    const r = compare({ clients: m }, rozia);
    const a = r.find((x) => x.broker === 'a@x.invalid');
    expect(a).toMatchObject({ expected: 1, missing: 1, missing_ids: ['1'] });
    const b = r.find((x) => x.broker === 'b@x.invalid');
    expect(b).toMatchObject({ broker_differs: 1, extra: 1 });
    expect(isClean(r)).toBe(false);
  });

  it('úplná zhoda je čistý výsledok', () => {
    const m = classify(rows, new Set(['1', '3']), users, clientReason);
    const r = compare({ clients: m }, [
      { entity: 'clients', source_id: '1', broker_email: 'a@x.invalid' },
      { entity: 'clients', source_id: '3', broker_email: 'b@x.invalid' },
    ]);
    expect(isClean(r)).toBe(true);
  });

  it('CLI na vymyslených údajoch: zhoda aj rozdiel', () => {
    const clients = parseCsv(readFileSync(join(FIX, 'clients.csv'), 'utf8')).rows;
    const ok = run('entity,source_id,broker_email\n' + clients.filter((c) => c.deleted !== '1' && c.canceled !== '1').map((c) => `clients,${c.id},`).join('\n'));
    expect(ok.stdout).toContain('Klienti');
    // bez makléra v Rozii sa zhoda nedosiahne, ak crm2 ma makléra: výsledok musí byť rozdiel, nie pád
    expect([0, 1]).toContain(ok.status);
    const empty = run('entity,source_id,broker_email\n');
    expect(empty.status).toBe(1);
    expect(empty.stdout).toContain('ROZDIEL');
  });
});
