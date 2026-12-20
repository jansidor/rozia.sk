-- Rozia CRM – 0038: indexy na cudzie kľúče, ktoré čítajú stránky CRM (Supabase performance advisor, „unindexed_foreign_keys“).
-- Nadväzuje na 0001 až 0037. Len pridáva indexy, nič nemení v údajoch ani v oprávneniach. Bezpečné spustiť opakovane.
-- Vybrané sú stĺpce, podľa ktorých sa filtruje alebo spája v detaile náboru, klienta, faktúr a ocenení; ostatné (created_by, reviewed_by …) sa nečítajú.

create index if not exists mandates_client on mandates (client_id);
create index if not exists mandates_branch on mandates (branch_id);
create index if not exists mandate_notes_mandate on mandate_notes (mandate_id);
create index if not exists financing_notes_mandate on financing_notes (mandate_id);
create index if not exists financing_status_history_mandate on financing_status_history (mandate_id);
create index if not exists handoffs_mandate on handoffs (mandate_id);
create index if not exists client_documents_client on client_documents (client_id);
create index if not exists client_documents_mandate on client_documents (mandate_id);
create index if not exists commission_ledger_mandate on commission_ledger (mandate_id);
create index if not exists invoices_client on invoices (client_id);
create index if not exists invoices_entity on invoices (entity_id);
create index if not exists valuations_client on valuations (client_id);
create index if not exists valuations_assigned on valuations (assigned_to);
create index if not exists valuations_branch on valuations (branch_id);
create index if not exists valuation_claims_valuation on valuation_claims (valuation_id);
create index if not exists buyer_inquiries_broker on buyer_inquiries (broker_id);
create index if not exists listing_photos_listing on listing_photos (listing_id);
