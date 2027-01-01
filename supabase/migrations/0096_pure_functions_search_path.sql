-- Rozia CRM – 0096: pevný search_path pre čisté pomocné funkcie (Supabase advisor "function_search_path_mutable").
-- Mení len nastavenie funkcií (telá ostávajú), bezpečné spustiť opakovane. Funkcie volajú jedna druhú v public, preto public, pg_temp.
alter function norm_text(text) set search_path = public, pg_temp;
alter function norm_phone(text) set search_path = public, pg_temp;
alter function norm_property_type(text) set search_path = public, pg_temp;
alter function valuation_props(valuations) set search_path = public, pg_temp;
alter function manual_property_type(text) set search_path = public, pg_temp;
alter function property_type_title(text) set search_path = public, pg_temp;
