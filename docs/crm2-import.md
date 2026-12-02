# Import z crm2 a knižnica šablón (migrácia 0011)

Zdroj dát je **crm2**, len na čítanie. Originálne CRM sa nikdy nečíta ani nezapisuje. K crm2 má prístup iba Janko; tento repozitár nikdy neobsahuje dáta klientov.

## Pravidlá súkromia
- CSV exporty zostávajú mimo repozitára (`import-data/` je v `.gitignore`) a nikdy do chatu ani PR.
- Nikdy sa neimportuje: číslo dokladu, poznámky, súhlasy, poštová adresa, pracovná pozícia (`NEVER_IMPORT` v `scripts/lib/najbyvanie-clients.mjs`).
- IČO/DIČ/IČ DPH a firma len s prepínačom `--with-company` (predvolene VYPNUTÉ).
- Skript v hlásení vypisuje len počty a názvy stĺpcov.

## Klienti
1. Janko exportuje CSV podľa `PROMPT-JANKO-EXPORT.md` (explicitné stĺpce).
2. Dry-run: `node scripts/import-najbyvanie.mjs --clients import-data/clients.csv --users import-data/users.csv --staff import-data/staff.txt`
3. SQL: pridaj `--sql import-data/import.najbyvanie.sql`; spusti **len na stagingu** v SQL Editore.
4. Upsert `on conflict (source, source_id) do nothing` (opakovateľné). Majiteľ a pobočka sa určia z `staff` podľa e-mailu (pobočky v crm2 sú nespoľahlivé).
5. Vrátenie: `delete from clients where import_batch_id = '<batch>';`

## Šablóny
`node scripts/seed-templates.mjs <priečinok s 84 súbormi>` je dry-run (manifest, duplicity cez SHA-256, kategórie). `--sql` vygeneruje vloženie, `--upload --yes-staging` nahrá do privátneho bucketu `crm-templates` (neotestované). `.doc` treba najprv previesť na `.docx`. Bez logov, tabuliek xlsx a priečinka Manažérstvo / Dohody s obchodnými zástupcami.
Predvolené pravidlá: `supabase/seed/document_rules_default.sql`.

## Predpoklady (predvolené voľby, na potvrdenie)
IČO/DIČ import vypnutý; AML dotazník povinný; vypĺňanie len pre ~12 šablón (odvodené šablóny už právnik skontroloval); 4 varianty zmluvy vyberá maklér; „kúpa“ len v knižnici; nehnuteľnosti (157) a dopyty (66) sa neimportujú; zrušení a zmazaní klienti sa preskočia.

Rozhodnutie 2. 12. 2026: klientov zatiaľ nekontaktujeme (import len do dátovej vrstvy); IČO/DIČ rozhodnutie zatiaľ nie je, prepínač ostáva vypnutý.
