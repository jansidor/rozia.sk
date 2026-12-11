-- Rozia CRM – 0030: limit hlasových prepisov aj pre nový nábor (ešte nemá ID).
-- Nadväzuje na 0029 (voice_quota). Rovnaký denný limit 30 použití na používateľa, zdieľaný s voice_quota. Bezpečné spustiť opakovane.
create or replace function voice_quota_new() returns void
  language plpgsql security definer set search_path = public as
$$
declare n int;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  select count(*) into n from audit_log where actor = auth.uid() and action = 'voice.used' and at > now() - interval '24 hours';
  if n >= 30 then raise exception 'Denný limit hlasových prepisov je vyčerpaný'; end if;
  perform audit('voice.used', 'mandates', null, '{}'::jsonb);
end $$;
revoke all on function voice_quota_new() from public, anon;
grant execute on function voice_quota_new() to authenticated;
