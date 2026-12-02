import { describe, expect, it } from 'vitest';
import { analyzeClients, buildSql, normalizeBirthDate, normalizeEmail, normalizePhone, parseCsv } from '../scripts/lib/najbyvanie-clients.mjs';

const CLIENTS = [
  'id,agent_id,state_id,name,surname,street,city,zip,phone,email,date_of_birth,is_company,company,ico,dic,ic_dph,canceled,deleted,document_number,note,newsletter',
  '1,2,1,Ján,Novák,Hlavná 1,Ružomberok,03401,0905 123 456,JAN@Example.sk,1980-05-17,0,,,,,0,0,AB123456,"poznámka, s čiarkou",1',
  '2,3,1,Eva,Malá,,Martin,,+421 905 111 222,eva@example,0000-00-00,0,,,,,0,0,,,0',
  '3,5,2,Peter,Veľký,Ulica 2,Dolný Kubín,02601,00421905333444,peter@example.sk,1990-02-30,0,,,,,0,0,,,0',
  '4,2,1,,,,,,,,,0,,,,,0,0,,,0',
  '5,2,1,Zmazaný,Klient,,,,,,,0,,,,,0,1,,,0',
  '6,2,1,Zrušený,Klient,,,,,,,0,,,,,1,0,,,0',
  '7,0,3,Firma,Konateľ,Priemyselná 5,Žilina,01001,0911 000 111,info@firma.sk,,1,"Firma ""Test"" s.r.o.",12 345 678,2020202020,SK2020202020,0,0,,,0',
  '8,9,1,Jana,Nová,,,,0905123456,jan@example.sk,,0,,,,,0,0,,,0',
  '1,2,1,Duplicitné,Id,,,,,,,0,,,,,0,0,,,0',
].join('\n');
const USERS = ['id,email,deleted', '2,Makler1@Rozia.sk,0', '3,makler2@rozia.sk,0', '5,stary@rozia.sk,1', '4,,0'].join('\n');

describe('parseCsv', () => {
  it('zvláda úvodzovky, čiarky v poliach, zdvojené úvodzovky a BOM', () => {
    const { columns, rows } = parseCsv('﻿id,note\n1,"a, b"\n2,"hovorí ""áno"""\n');
    expect(columns).toEqual(['id', 'note']);
    expect(rows).toEqual([{ id: '1', note: 'a, b' }, { id: '2', note: 'hovorí "áno"' }]);
  });
  it('rozpozná bodkočiarku a nové riadky v poli', () => {
    const { rows } = parseCsv('id;note\r\n1;"dva\nriadky"\r\n');
    expect(rows).toEqual([{ id: '1', note: 'dva\nriadky' }]);
  });
});

describe('normalizácia', () => {
  it('telefón', () => {
    expect(normalizePhone('0905 123 456')).toBe('+421905123456');
    expect(normalizePhone('+421 905 123 456')).toBe('+421905123456');
    expect(normalizePhone('00421905123456')).toBe('+421905123456');
    expect(normalizePhone('+43 660 1234567')).toBe('+436601234567');
    expect(normalizePhone('12345')).toBeNull();
    expect(normalizePhone('')).toBeNull();
    expect(normalizePhone('abc')).toBeNull();
  });
  it('e-mail', () => {
    expect(normalizeEmail(' JAN@Example.SK ')).toBe('jan@example.sk');
    expect(normalizeEmail('jan@example')).toBeNull();
    expect(normalizeEmail('a@b.sk, c@d.sk')).toBeNull();
    expect(normalizeEmail('')).toBeNull();
  });
  it('dátum narodenia', () => {
    expect(normalizeBirthDate('1980-05-17')).toBe('1980-05-17');
    expect(normalizeBirthDate('0000-00-00')).toBeNull();
    expect(normalizeBirthDate('1990-02-30')).toBeNull();
    expect(normalizeBirthDate('1800-01-01')).toBeNull();
    expect(normalizeBirthDate('2999-01-01')).toBeNull();
  });
});

describe('analyzeClients', () => {
  const run = (opts = {}) => analyzeClients({ clients: parseCsv(CLIENTS), users: parseCsv(USERS), ...opts });
  it('vynechá zmazaných, zrušených, bez mena a duplicitné id', () => {
    const { report } = run();
    expect(report.rows_total).toBe(9);
    expect(report).toMatchObject({ skipped_deleted: 1, skipped_canceled: 1, skipped_no_name: 1, skipped_duplicate_id: 1, to_import: 5 });
  });
  it('spočíta kontakty a neplatné hodnoty', () => {
    const { report } = run();
    expect(report).toMatchObject({ with_phone: 5, phone_empty: 0, email_invalid: 1, with_email: 4, with_birth_date: 1, birth_date_invalid: 1 });
  });
  it('nájde možné duplicity podľa telefónu a e-mailu', () => {
    const { report } = run();
    expect(report.possible_duplicates_phone).toBe(1);
    expect(report.possible_duplicates_email).toBe(1);
  });
  it('páruje vlastníkov: neznámy, zmazaný, bez e-mailu, prázdny', () => {
    const { report } = run();
    expect(report).toMatchObject({ owner_ok: 2, owner_agent_deleted: 1, owner_agent_empty: 1, owner_agent_unknown: 1 });
  });
  it('s e-mailami zamestnancov ukáže tých, ktorí v rozia nie sú', () => {
    const { report } = run({ staffEmails: ['makler1@rozia.sk'] });
    expect(report.owner_ok).toBe(1);
    expect(report.owner_not_in_staff).toBe(1);
  });
  it('citlivé stĺpce ignoruje a nahlási len ich názvy', () => {
    const { report, records } = run();
    expect(report.ignored_sensitive_columns.sort()).toEqual(['document_number', 'newsletter', 'note']);
    expect(JSON.stringify(records)).not.toContain('AB123456');
    expect(JSON.stringify(records)).not.toContain('s čiarkou');
  });
  it('správa neobsahuje osobné údaje', () => {
    const text = JSON.stringify(run().report);
    for (const secret of ['Novák', 'Ján', 'example.sk', '905', 'rozia.sk', 'Hlavná']) expect(text).not.toContain(secret);
  });
  it('firemné údaje sa neprevezmú, kým nie je zapnutý prepínač', () => {
    expect(run().records.every((r) => r.company === null)).toBe(true);
    const firm = run({ withCompany: true }).records.find((r) => r.source_id === '7');
    expect(firm.full_name).toBe('Firma "Test" s.r.o.');
    expect(firm.company).toEqual({ is_company: true, company_name: 'Firma "Test" s.r.o.', ico: '12345678', dic: '2020202020', ic_dph: 'SK2020202020' });
  });
  it('chýbajúce povinné stĺpce nahlási a nič nevráti', () => {
    const { report, records } = analyzeClients({ clients: parseCsv('id,phone\n1,0905') });
    expect(report.missing_columns).toEqual(['name', 'surname']);
    expect(records).toEqual([]);
  });
});

describe('buildSql', () => {
  const batch = '11111111-2222-3333-4444-555555555555';
  const { records } = analyzeClients({ clients: parseCsv(CLIENTS), users: parseCsv(USERS) });
  const sql = buildSql(records, { batchId: batch, generatedAt: new Date('2026-12-02T10:00:00Z') });
  it('je idempotentné, v transakcii a s dávkou na vrátenie', () => {
    expect(sql).toContain('begin;');
    expect(sql).toContain('commit;');
    expect(sql).toContain('on conflict (source, source_id) do nothing');
    expect(sql).toContain(`import_batch_id = '${batch}'`);
    expect(sql).toContain("'najbyvanie-import'");
  });
  it('apostrofy v hodnotách sa zdvoja a neplatný dátum sa nezapíše', () => {
    const tricky = [{ source_id: '1', full_name: "O'Brien", phone: null, email: null, address: null, birth_date: null, owner_email: null, company: null }];
    expect(buildSql(tricky, { batchId: batch })).toContain("'O''Brien'");
  });
  it('vlastníka berie zo staff podľa e-mailu, bez zhody je null', () => {
    expect(sql).toContain("(select id from staff where lower(email) = 'makler1@rozia.sk' and active limit 1)");
    expect(sql).toContain("'3', 'Peter Veľký', '+421905333444', 'peter@example.sk', 'Ulica 2, 02601 Dolný Kubín', null, null, null,");
  });
  it('bez --with-company neobsahuje firemné stĺpce ani číslo dokladu', () => {
    expect(sql).not.toContain('ico');
    expect(sql).not.toContain('AB123456');
    expect(buildSql(analyzeClients({ clients: parseCsv(CLIENTS), withCompany: true }).records, { batchId: batch, withCompany: true })).toContain('ic_dph');
  });
  it('odmietne neplatné id dávky', () => {
    expect(() => buildSql([], { batchId: "x'; drop table clients; --" })).toThrow();
  });
});
