-- Testy k migrácii 0034 (leady z nacenime k tomu istému odhadu sa spoja do jedného klienta a jedného ocenenia).
-- Spúšťa sa PO 0034. Všetko beží v transakcii a vráti sa (ROLLBACK). Úspech = výsledok "VŠETKY TESTY 0034 PRESLI".
begin;

create function pg_temp.ingest(p_id int, p_payload jsonb) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  set local role service_role;
  r := ingest_nacenime_event('nacenime-lead-' || p_id, p_payload || jsonb_build_object('id', p_id));
  reset role; perform set_config('request.jwt.claims', '', true);
  return r;
end $$;

insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000000d001', 'T29-Ružomberok', 'Ružomberok');
insert into municipalities (name, district) values ('Testovo29', 'T29-Okres');
insert into branch_districts (branch_id, district) values ('00000000-0000-0000-0000-00000000d001', 'T29-Okres');

do $$
declare
  base jsonb := '{"zdroj":"nacenime.sk","vytvorene":"2026-12-15T15:39:00+00:00","typ":"Byt","vymera":55,"stav":"Čiastočná rekonštrukcia",
                  "adresa":"Hlavná 1","psc":"034 01","obec":"Testovo29","cena_od":104000,"cena_do":129000,"vysledok":"ok","dovod":null,
                  "predstava_ceny":null,"dom_popis":null,"meno":null,"telefon":null,"email":null}';
  pdf jsonb; tel jsonb; r1 jsonb; r2 jsonb; n int; cl clients; val valuations; v1 uuid; v2 uuid;
begin
  pdf := base || '{"ziadost":"pdf_suhlas","email":"Zakaznik@Example.sk","odhad_id":5001}';
  tel := base || '{"ziadost":"telefonat","meno":"Test Zákazník","telefon":"0900 000 000","odhad_id":5001,"dovod":"Predaj"}';

  -- M1. PDF (e-mail) a potom telefonát (meno, telefón) k tomu istému odhadu = jeden klient a jedno ocenenie
  r1 := pg_temp.ingest(7001, pdf);
  assert r1 ->> 'status' = 'processed', format('M1a %s', r1);
  r2 := pg_temp.ingest(7002, tel);
  assert r2 ->> 'status' = 'processed', format('M1b %s', r2);
  assert r1 ->> 'valuation_id' = r2 ->> 'valuation_id', 'M1c rovnaké ocenenie';
  select count(*) into n from valuations where payload ->> 'odhad_id' = '5001'; assert n = 1, 'M1d jedno ocenenie';
  select * into val from valuations where payload ->> 'odhad_id' = '5001';
  select * into cl from clients where id = val.client_id;
  assert cl.full_name = 'Test Zákazník' and cl.phone = '0900 000 000' and cl.email = 'zakaznik@example.sk', 'M1e klient má meno, telefón aj e-mail';
  select count(*) into n from clients where source = 'nacenime' and source_id in ('7001', '7002'); assert n = 1, 'M1f jeden klient';
  assert val.payload ->> 'ziadost' = 'telefonat' and val.payload ->> 'dovod' = 'Predaj', 'M1g žiadosť o telefonát a dôvod doplnené';
  assert val.branch_id = '00000000-0000-0000-0000-00000000d001' and val.status = 'nepridelene', 'M1h pridelenie sa nezmenilo';
  select count(*) into n from inbound_events where event_id in ('nacenime-lead-7001', 'nacenime-lead-7002') and status = 'processed';
  assert n = 2, 'M1i obe udalosti spracované';
  select count(*) into n from audit_log where action = 'inbound.merged'; assert n = 1, 'M1j spojenie je v audite';

  -- M2. opakované doručenie spojenej udalosti nič nezmení
  r2 := pg_temp.ingest(7002, tel);
  assert r2 ->> 'status' = 'duplicate', format('M2a %s', r2);
  select count(*) into n from clients where source = 'nacenime' and source_id in ('7001', '7002'); assert n = 1, 'M2b stále jeden klient';

  -- M3. opačné poradie: telefonát, potom PDF
  perform pg_temp.ingest(7003, tel || '{"odhad_id":5002}');
  r2 := pg_temp.ingest(7004, pdf || '{"odhad_id":5002}');
  select count(*) into n from valuations where payload ->> 'odhad_id' = '5002'; assert n = 1, 'M3a jedno ocenenie';
  select c.* into cl from clients c join valuations v on v.client_id = c.id where v.payload ->> 'odhad_id' = '5002';
  assert cl.full_name = 'Test Zákazník' and cl.phone = '0900 000 000' and cl.email = 'zakaznik@example.sk', 'M3b údaje doplnené z oboch';

  -- M4. iný telefón alebo e-mail pri tom istom odhade = iný človek, spojenie sa nerobí
  perform pg_temp.ingest(7005, tel || '{"odhad_id":5003}');
  perform pg_temp.ingest(7006, tel || '{"odhad_id":5003,"telefon":"0911 222 333","meno":"Iný Človek"}');
  select count(*) into n from clients where source_id in ('7005', '7006'); assert n = 2, 'M4a rôzny telefón = dvaja klienti';
  perform pg_temp.ingest(7007, pdf || '{"odhad_id":5004,"email":"a@x.sk"}');
  perform pg_temp.ingest(7008, tel || '{"odhad_id":5004,"email":"b@x.sk"}');
  select count(*) into n from clients where source_id in ('7007', '7008'); assert n = 2, 'M4b rôzny e-mail = dvaja klienti';

  -- M5. bez odhad_id alebo s iným odhad_id sa nespája
  perform pg_temp.ingest(7009, tel - 'odhad_id');
  perform pg_temp.ingest(7010, pdf - 'odhad_id');
  select count(*) into n from clients where source_id in ('7009', '7010'); assert n = 2, 'M5a bez odhad_id dvaja klienti';
  perform pg_temp.ingest(7011, tel || '{"odhad_id":5005}');
  perform pg_temp.ingest(7012, pdf || '{"odhad_id":5006}');
  select count(*) into n from clients where source_id in ('7011', '7012'); assert n = 2, 'M5b iný odhad = iný klient';
  perform pg_temp.ingest(7013, tel || '{"odhad_id":"abc"}');
  select count(*) into n from valuations where source_id = '7013' and not (payload ? 'odhad_id'); assert n = 1, 'M5c neplatné odhad_id sa ignoruje';

  -- M6. staré ocenenie (nad 7 dní) sa nespája (po výmene databázy nacenime by sa mohli čísla odhadov opakovať)
  perform pg_temp.ingest(7014, pdf || '{"odhad_id":5007}');
  update valuations set created_at = now() - interval '8 days' where source_id = '7014';
  perform pg_temp.ingest(7015, tel || '{"odhad_id":5007}');
  select count(*) into n from clients where source_id in ('7014', '7015'); assert n = 2, 'M6a po 7 dňoch sa nespája';

  raise notice 'VŠETKY TESTY 0034 PRESLI';
end $$;

rollback;

select 'VŠETKY TESTY 0034 PRESLI' as vysledok;
