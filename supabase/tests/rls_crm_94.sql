-- Testy k migrácii 0094 (spájanie leadov z nacenime podľa telefónu v rôznych zápisoch).
-- Spúšťa sa PO 0094. Všetko beží v transakcii a vráti sa (ROLLBACK). Úspech = výsledok "VŠETKY TESTY 0094 PRESLI".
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

insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000000d094', 'T94-Ružomberok', 'Ružomberok');
insert into municipalities (name, district) values ('Testovo94', 'T94-Okres');
insert into branch_districts (branch_id, district) values ('00000000-0000-0000-0000-00000000d094', 'T94-Okres');

do $$
declare
  base jsonb := '{"zdroj":"nacenime.sk","vytvorene":"2026-12-15T15:39:00+00:00","typ":"Byt","vymera":55,"stav":"Čiastočná rekonštrukcia",
                  "adresa":"Hlavná 1","psc":"034 01","obec":"Testovo94","cena_od":104000,"cena_do":129000,"vysledok":"ok","dovod":null,
                  "predstava_ceny":null,"dom_popis":null,"meno":"Test Zákazník","telefon":null,"email":null,"ziadost":"telefonat"}';
  n int;
begin
  -- P1. „0905 123 456“ a „+421 905 123 456“ k tomu istému odhadu = jeden klient
  perform pg_temp.ingest(9401, base || '{"odhad_id":9001,"telefon":"0905 123 456"}');
  perform pg_temp.ingest(9402, base || '{"odhad_id":9001,"telefon":"+421 905 123 456","ziadost":"pdf_suhlas","email":"p@x.sk"}');
  select count(*) into n from clients where source_id in ('9401', '9402'); assert n = 1, 'P1a rovnaké číslo v inom zápise = jeden klient';
  select count(*) into n from valuations where payload ->> 'odhad_id' = '9001'; assert n = 1, 'P1b jedno ocenenie';

  -- P2. iné číslo (líši sa posledná číslica) sa nespája
  perform pg_temp.ingest(9403, base || '{"odhad_id":9002,"telefon":"0905 123 456"}');
  perform pg_temp.ingest(9404, base || '{"odhad_id":9002,"telefon":"+421 905 123 457"}');
  select count(*) into n from clients where source_id in ('9403', '9404'); assert n = 2, 'P2 iné číslo = dvaja klienti';

  -- P3. krátke čísla sa porovnávajú ako doteraz (rovnaké nečíslice)
  perform pg_temp.ingest(9405, base || '{"odhad_id":9003,"telefon":"12 34"}');
  perform pg_temp.ingest(9406, base || '{"odhad_id":9003,"telefon":"1234","ziadost":"pdf_suhlas","email":"q@x.sk"}');
  select count(*) into n from clients where source_id in ('9405', '9406'); assert n = 1, 'P3 krátke číslo sa porovná po odstránení nečíslic';

  raise notice 'VŠETKY TESTY 0094 PRESLI';
end $$;

rollback;

select 'VŠETKY TESTY 0094 PRESLI' as vysledok;
