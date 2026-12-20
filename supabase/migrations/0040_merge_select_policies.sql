-- Rozia CRM – 0040: koniec dvojitých povolených politík na SELECT (Supabase advisor „multiple_permissive_policies“).
-- Nadväzuje na 0001 až 0039. Oprávnenia ostávajú rovnaké, len sa nevyhodnocujú dve politiky na ten istý dotaz.
--  1) Politiky „admin write …“ boli FOR ALL, takže pridávali ďalšiu politiku aj na SELECT. Rozdelené na INSERT, UPDATE a DELETE.
--     Čítanie admina pokrýva existujúca politika na čítanie (app_is_admin() ⊂ broker/admin/finance).
--  2) mandates: „broker read“ a „finance read“ sú spojené do jednej („mandates read“, výrazy cez OR).
--  3) valuations: „admin write“ a „assigned update“ na UPDATE sú spojené do jednej („valuations update“, výrazy cez OR).
-- Bezpečné spustiť opakovane.

do $$
declare
  t text;
  w text;
begin
  for t, w in values
    ('app_settings', 'admin write settings'),
    ('branch_districts', 'admin write branch districts'),
    ('branches', 'admin write branches'),
    ('document_rules', 'rules admin write'),
    ('municipalities', 'admin write municipalities'),
    ('staff', 'admin write staff')
  loop
    execute format('drop policy if exists %I on public.%I', w, t);
    execute format('drop policy if exists %I on public.%I', w || ' insert', t);
    execute format('drop policy if exists %I on public.%I', w || ' update', t);
    execute format('drop policy if exists %I on public.%I', w || ' delete', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (app_is_admin())', w || ' insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (app_is_admin()) with check (app_is_admin())', w || ' update', t);
    execute format('create policy %I on public.%I for delete to authenticated using (app_is_admin())', w || ' delete', t);
  end loop;
end $$;

-- mandates: jedno čítanie pre makléra, admina a financie
drop policy if exists "mandates broker read" on public.mandates;
drop policy if exists "mandates finance read" on public.mandates;
drop policy if exists "mandates read" on public.mandates;
create policy "mandates read" on public.mandates for select to authenticated
  using ((broker_id = (select auth.uid())) or app_is_admin() or app_is_finance());

-- valuations: admin zapisuje všetko, pridelený maklér len svoje ocenenia do stavov pridelene/archiv
drop policy if exists "valuations admin write" on public.valuations;
drop policy if exists "valuations assigned update" on public.valuations;
drop policy if exists "valuations admin insert" on public.valuations;
drop policy if exists "valuations admin delete" on public.valuations;
drop policy if exists "valuations update" on public.valuations;
create policy "valuations admin insert" on public.valuations for insert to authenticated with check (app_is_admin());
create policy "valuations admin delete" on public.valuations for delete to authenticated using (app_is_admin());
create policy "valuations update" on public.valuations for update to authenticated
  using (app_is_admin() or assigned_to = (select auth.uid()))
  with check (app_is_admin() or (assigned_to = (select auth.uid()) and status = any (array['pridelene', 'archiv'])));
