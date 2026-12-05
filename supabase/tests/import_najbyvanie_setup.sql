-- Príprava pre test importu z crm2 (vymyslené dáta z tests/fixtures/crm2). Spúšťa sa v CI na čistej databáze PO migráciách a seed pobočiek.
-- Dvaja makléri v Tíme s e-mailmi z fixtures/crm2/users.csv. Postup v CI: setup → import SQL 2× → import_najbyvanie_check.sql.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000c2a1', 'makler.a@priklad.invalid'),
  ('00000000-0000-0000-0000-00000000c2b1', 'makler.b@priklad.invalid');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-00000000c2a1', (select id from branches where name = 'Ružomberok'), 'broker', 'Maklér A', 'makler.a@priklad.invalid'),
  ('00000000-0000-0000-0000-00000000c2b1', (select id from branches where name = 'Martin'), 'broker', 'Maklér B', 'Makler.B@priklad.invalid');
