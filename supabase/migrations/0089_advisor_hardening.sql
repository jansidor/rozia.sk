-- Rozia CRM – 0089: opravy z kontroly Supabase (advisors) 31. 12. 2026. Mení len nastavenia, nie údaje ani správanie.
--  1) RLS pravidlá čítania používajú (select auth.uid()), takže sa auth.uid() vyhodnotí raz na dopyt, nie na každý riadok (8 pravidiel).
--  2) 13 pomocných a strážnych funkcií dostáva pevný search_path (chráni pred podvrhnutím objektov v inej schéme).
-- Bezpečné spustiť opakovane.

alter policy "push read own" on public.push_subscriptions using (staff_id = (select auth.uid()));
alter policy "calendar feed read own" on public.calendar_feeds using (staff_id = (select auth.uid()));
alter policy "read own or admin profile" on public.staff_profiles using (staff_id = (select auth.uid()) or app_is_admin());
alter policy "google link read own" on public.google_calendar_links using (staff_id = (select auth.uid()));
alter policy "issue reports read" on public.issue_reports using (staff_id = (select auth.uid()) or app_is_admin());
alter policy "chat reads own" on public.chat_reads using (staff_id = (select auth.uid()));
alter policy "direct read participants" on public.direct_messages
  using (deleted_at is null and (sender_id = (select auth.uid()) or recipient_id = (select auth.uid())));
alter policy "mandate doc data read" on public.mandate_doc_data
  using (exists (select 1 from public.mandates m where m.id = mandate_doc_data.mandate_id and (m.broker_id = (select auth.uid()) or app_is_admin())));

alter function public.norm_text(text) set search_path = public, pg_temp;
alter function public.norm_phone(text) set search_path = public, pg_temp;
alter function public.norm_email(text) set search_path = public, pg_temp;
alter function public.norm_property_type(text) set search_path = public, pg_temp;
alter function public.manual_property_type(text) set search_path = public, pg_temp;
alter function public.property_type_title(text) set search_path = public, pg_temp;
alter function public.looks_like_birth_no(text) set search_path = public, pg_temp;
alter function public.property_similarity(jsonb, jsonb) set search_path = public, pg_temp;
alter function public.rule_matches(jsonb, text, text) set search_path = public, pg_temp;
alter function public.valuation_props(valuations) set search_path = public, pg_temp;
alter function public.guard_financing_columns() set search_path = public, pg_temp;
alter function public.guard_valuation_columns() set search_path = public, pg_temp;
alter function public.guard_mandate_columns() set search_path = public, pg_temp;
