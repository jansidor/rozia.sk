-- Rozia CRM – 0032: triggerové funkcie notify_* nemajú byť volateľné cez /rest/v1/rpc.
-- Sú to SECURITY DEFINER triggery (0026 a ďalšie). Spúšťa ich databáza pri zmene riadku, EXECUTE pre anon/authenticated
-- nepotrebujú (oprávnenie sa kontroluje len pri CREATE TRIGGER). Bezpečné spustiť opakovane.
do $$
declare f text;
begin
  foreach f in array array['notify_broker_invoice', 'notify_commission', 'notify_credit', 'notify_deal_step', 'notify_lead'] loop
    if to_regprocedure('public.' || f || '()') is not null then
      execute format('revoke all on function public.%I() from public, anon, authenticated', f);
    end if;
  end loop;
end $$;
