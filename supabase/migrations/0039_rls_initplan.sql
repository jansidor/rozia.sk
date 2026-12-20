-- Rozia CRM – 0039: RLS politiky volajú auth.uid() ako (select auth.uid()), aby sa vyhodnotilo raz na dotaz, nie pre každý riadok
-- (Supabase performance advisor „auth_rls_initplan“). Nadväzuje na 0001 až 0038.
-- Význam politík sa nemení: rovnaký výraz, len obalený do poddotazu. Rolu (TO) a typ politiky (ALTER POLICY) nechá tak.
-- Bezpečné spustiť opakovane: už obalené politiky sa preskočia.

do $$
declare
  p record;
  sql text;
begin
  for p in
    select schemaname, tablename, policyname, qual, with_check
    from pg_policies
    where schemaname = 'public'
      and (coalesce(qual, '') || coalesce(with_check, '')) ~ 'auth\.uid\(\)'
      and (coalesce(qual, '') || coalesce(with_check, '')) !~* 'select auth\.uid'
  loop
    sql := format('alter policy %I on %I.%I', p.policyname, p.schemaname, p.tablename);
    if p.qual is not null then
      sql := sql || ' using (' || replace(p.qual, 'auth.uid()', '(select auth.uid())') || ')';
    end if;
    if p.with_check is not null then
      sql := sql || ' with check (' || replace(p.with_check, 'auth.uid()', '(select auth.uid())') || ')';
    end if;
    execute sql;
  end loop;
end $$;
