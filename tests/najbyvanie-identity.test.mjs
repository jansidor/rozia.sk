import { describe, expect, it } from 'vitest';
import { matchClients, shortHash } from '../scripts/lib/najbyvanie-identity.mjs';
import { parseDump, toCsv } from '../scripts/crm1-dump-to-csv.mjs';

describe('spárovanie klientov originálu s Roziou (crm2 má prečíslované id)', () => {
  const rozia = [
    // v Rozii (z crm2) má id 5 iného človeka ako v origináli
    { source: 'najbyvanie-import', source_id: '5', owner: 'a', ph: shortHash('+421900000001'), eh: shortHash('jan@x.sk') },
    { source: 'najbyvanie-import', source_id: '6', owner: 'b', ph: '-', eh: shortHash('eva@x.sk') },
  ];
  it('páruje podľa telefónu a e-mailu, nie podľa id', () => {
    const originals = [
      { source_id: '5', phone: '+421900000099', email: 'iny@x.sk', owner_email: 'a@r.sk' }, // rovnaké id, iný človek
      { source_id: '40', phone: '+421900000001', email: 'jan@x.sk', owner_email: 'a@r.sk' }, // iné id, ten istý človek
      { source_id: '41', phone: null, email: 'eva@x.sk', owner_email: 'c@r.sk' },
    ];
    const { rows, stats } = matchClients(originals, rozia);
    expect(rows[0]).toEqual({ id: '5', kind: 'nový' });
    expect(rows[1]).toMatchObject({ id: '40', kind: 'v Rozii', rozia: 'najbyvanie-import:5', same_owner: true });
    expect(rows[2]).toMatchObject({ id: '41', kind: 'v Rozii', same_owner: false });
    expect(stats).toMatchObject({ total: 3, nový: 1, 'v Rozii': 2, owner_same: 1, owner_differs: 1 });
  });
  it('viac zhôd sa nepáruje automaticky', () => {
    const dup = [...rozia, { source: 'nacenime', source_id: '11', owner: '-', ph: '-', eh: shortHash('jan@x.sk') }];
    const { rows } = matchClients([{ source_id: '1', phone: '+421900000001', email: 'jan@x.sk' }], dup);
    expect(rows[0].kind).toBe('viac zhôd');
  });
});

describe('mysqldump → CSV', () => {
  const dump = [
    'CREATE TABLE `clients` (', '  `id` int(11) NOT NULL,', '  `name` varchar(50),', '  `note` text,', '  PRIMARY KEY (`id`)', ') ENGINE=InnoDB;',
    "INSERT INTO `clients` VALUES", "(1,'Ján, \\'Jano\\'','tajné'),", "(2,NULL,'a''b');",
    'CREATE TABLE `users` (', '  `id` int(11) NOT NULL,', '  `email` varchar(50),', '  `password` varchar(99),', ') ENGINE=InnoDB;',
    "INSERT INTO `users` VALUES (7,'a@x.sk','HASH');",
  ].join('\n');
  it('prečíta riadky vrátane úvodzoviek a NULL a vyberie len povolené stĺpce', () => {
    const d = parseDump(dump, new Set(['clients', 'users']));
    expect(d.clients).toEqual([{ id: '1', name: "Ján, 'Jano'", note: 'tajné' }, { id: '2', name: null, note: "a'b" }]);
    const csv = toCsv(d.users, ['id', 'email']);
    expect(csv).toBe('id,email\n7,a@x.sk\n');
    expect(csv).not.toContain('HASH');
    expect(toCsv(d.clients, ['id', 'name'])).toBe('id,name\n1,"Ján, \'Jano\'"\n2,\n');
  });
});
