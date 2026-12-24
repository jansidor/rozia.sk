-- Príprava pre test importu nehnuteľností z originálu (tests/fixtures/crm1): dvaja makléri ako v import_najbyvanie_setup.sql a jeden skutočný klient (majiteľ nehnuteľnosti 301).
\i supabase/tests/import_najbyvanie_setup.sql
insert into clients (id, source, source_id, full_name, phone, owner_id, branch_id) values
  ('00000000-0000-0000-0000-0000000c0f09', 'najbyvanie-import', '9', 'Vymyslený Majiteľ', '+421900000099',
   '00000000-0000-0000-0000-00000000c2a1', (select id from branches where name = 'Ružomberok'));
