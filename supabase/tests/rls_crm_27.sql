-- Testy k migrácii 0032 (notify_* triggery nie sú volateľné cez API). Spúšťa sa PO 0032.
-- Beží v transakcii a vráti sa (ROLLBACK). Úspech = "VŠETKY TESTY 0032 PRESLI".
begin;
do $$
declare f text;
begin
  foreach f in array array['notify_broker_invoice', 'notify_commission', 'notify_credit', 'notify_deal_step', 'notify_lead'] loop
    if has_function_privilege('anon', 'public.' || f || '()', 'execute') then raise exception 'anon smie volať %', f; end if;
    if has_function_privilege('authenticated', 'public.' || f || '()', 'execute') then raise exception 'authenticated smie volať %', f; end if;
  end loop;
  raise notice 'VŠETKY TESTY 0032 PRESLI';
end $$;
rollback;
