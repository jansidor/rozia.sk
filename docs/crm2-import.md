# Import z crm2 a knižnica šablón (migrácia 0011)

Zdroj dát je **crm2**, len na čítanie. Originálne CRM sa nikdy nečíta ani nezapisuje. K crm2 má prístup iba Janko; tento repozitár nikdy neobsahuje dáta klientov.

## Pravidlá súkromia
- CSV exporty zostávajú mimo repozitára (`import-data/` je v `.gitignore`) a nikdy do chatu ani PR.
- Nikdy sa neimportuje: číslo dokladu, poznámky, súhlasy, poštová adresa, pracovná pozícia (`NEVER_IMPORT` v `scripts/lib/najbyvanie-clients.mjs`).
- IČO/DIČ/IČ DPH a firma len s prepínačom `--with-company` (predvolene VYPNUTÉ).
- Skript v hlásení vypisuje len počty a názvy stĺpcov.

## Klienti, nehnuteľnosti a dopyty
1. Janko exportuje CSV podľa návodu `crm2/NAVOD-JANKO-EXPORT-CSV.md` v priečinku projektu (len SELECT, explicitné stĺpce, 12 súborov so štandardnými názvami).
2. Dry-run (nič nezapíše, nepripája sa k žiadnej databáze, vypíše len počty): `node scripts/import-najbyvanie.mjs --dir import-data`
3. SQL: pridaj `--sql import-data/import.najbyvanie.sql`; spusti **len na stagingu** v SQL Editore. Klienti aj nábory sú v jednej transakcii.
4. Opakovateľné: `on conflict (source, source_id) do nothing` pre klientov aj nábory. Majiteľ a pobočka klienta sa určia zo `staff` podľa e-mailu (pobočky v crm2 sú nespoľahlivé). Po pozvaní ďalších maklérov sa dá súbor spustiť znova, doplnia sa len chýbajúce nábory (existujúci klienti sa nemenia).
5. Vrátenie: najprv `delete from mandates m using clients c where m.client_id = c.id and m.source = 'najbyvanie-import' and c.import_batch_id = '<batch>';`, potom `delete from clients where import_batch_id = '<batch>';`

### Nehnuteľnosti (`n_properties` → `mandates`)
- Nábor v rozia musí mať klienta a makléra. Väzba na klienta sa berie z `n_properties.client_id` alebo z `property_clients`. **V crm2 je `property_clients` prázdna**, takže ak `n_properties` nemá `client_id`, neprejde nič a dry-run to povie (`client_link_source: žiadna`).
- Klient musí byť medzi importovanými (zmazaní a zrušení sa preskočia, ich nehnuteľnosti tiež).
- Maklér podľa e-mailu v `staff`; ak chýba, vezme sa vlastník klienta; ak nie je ani ten, nehnuteľnosť sa preskočí (`skipped_no_broker`).
- Prevod číselníkov podľa názvu (`scripts/lib/najbyvanie-properties.mjs`): akcia → `predaj`/`prenajom` (kúpa sa preskočí), kategória → `byty`/`domy`/`pozemky`/`komercnepriestory`/`stavby`, stav → `aktivny`/`predany`/`archiv`. Neznámy stav ide do archívu, neznáme hodnoty dry-run vypíše podľa názvu číselníka (`unmapped_*`).
- Nikdy sa neprenáša: `data`, provízie, predajná cena, tipy, spolupráca, poznámky (`PROPERTY_NEVER_IMPORT`).

### Dopyty (`inquiries` → `buyer_inquiries`, migrácia 0037)
Prenáša sa len väzba na importovaného klienta, maklér (podľa e-mailu v `staff`), stav (aktívny/uzavretý/iný + pôvodný názov) a kategórie (prevedené na typy rozia z `inquiry_categories` + `n_categories`). Voľný text ani kontakty nie. Dopyty zmazané alebo bez importovaného klienta sa preskočia. V CRM sa zobrazujú na karte klienta („Dopyty kupujúceho“), vidí ich majiteľ klienta a admin; anonymizáciou klienta sa zmažú.
- Spolu s klientmi: `node scripts/import-najbyvanie.mjs --dir import-data --sql …` (dopyty sú v tom istom SQL).
- Len dopyty na databázu, kde klienti už sú (napr. prod): `--inquiries-only`. Potrebné súbory: `clients.csv`, `users.csv`, `inquiries.csv`, `inquiry_categories.csv`, `n_categories.csv`, `inquiry_states.csv`.
- Vrátenie: `delete from buyer_inquiries where import_batch_id = '<batch>';`

### Test
CI (job `databaza`) vygeneruje SQL z vymyslených dát `tests/fixtures/crm2`, spustí ho dvakrát a overí počty, prevod a vrátenie dávky (`supabase/tests/import_najbyvanie_*.sql`).

## Šablóny
`node scripts/seed-templates.mjs <priečinok s 84 súbormi>` je dry-run (manifest, duplicity cez SHA-256, kategórie). `--sql` vygeneruje vloženie, `--upload --yes-staging` nahrá do privátneho bucketu `crm-templates`. `.doc` treba najprv previesť na `.docx`. Bez logov, tabuliek xlsx a priečinka Manažérstvo / Dohody s obchodnými zástupcami.
Predvolené pravidlá: `supabase/seed/document_rules_default.sql`.

## Predpoklady (predvolené voľby, na potvrdenie)
IČO/DIČ import vypnutý; AML dotazník povinný; vypĺňanie len pre ~12 šablón (odvodené šablóny už právnik skontroloval); 4 varianty zmluvy vyberá maklér; „kúpa“ len v knižnici; nehnuteľnosti (157) sa importujú len s väzbou na importovaného klienta, dopyty (66) sa len spočítajú; zrušení a zmazaní klienti sa preskočia.

Rozhodnutie 2. 12. 2026: klientov zatiaľ nekontaktujeme (import len do dátovej vrstvy); IČO/DIČ rozhodnutie zatiaľ nie je, prepínač ostáva vypnutý.

### Knižnica v CRM (od 4. 12. 2026)
- Menu **Šablóny** (maklér, admin) zobrazí najnovšiu verziu každej šablóny podľa kategórie; pri nábore sú navrhnuté dokumenty odkazom na stiahnutie.
- Súbor sa vydá cez `/crm/sablony/<kód>/`: rola sa overí reláciou, riadok sa číta v mene používateľa (RLS) a server vráti podpísaný odkaz platný 60 s. Bucket ostáva privátny, bez politík.
- Vercel potrebuje `SUPABASE_SERVICE_ROLE_KEY` aj pre Preview, inak sťahovanie na náhľade vráti chybu „Súbor šablóny sa nepodarilo pripraviť“.

### Postup nahratia (staging)
1. `.doc` previesť na `.docx` (`soffice --headless --convert-to docx`), potom dry-run so `--manifest` a `--sql`.
2. Bucket (SQL Editor): `insert into storage.buckets (id, name, public) values ('crm-templates', 'crm-templates', false) on conflict (id) do nothing;`
3. Súbory: `node scripts/seed-templates.mjs <priečinok> --upload --yes-staging` (premenné stagingu v prostredí, nikdy v repe).
4. Riadky: vygenerované SQL v SQL Editore. Kontrola: `select count(*) from document_templates;` a `select count(*) from storage.objects where bucket_id = 'crm-templates';` majú rovnaký počet.
Pri knižnici zo 4. 12. 2026: 84 súborov, 73 na import, 3 duplikáty, 6 log, 2 tabuľky xlsx (Manažérstvo).

## Porovnanie so starým CRM (v deň prechodu)
Po importe sa dá overiť, že každý maklér má v Rozii to, čo v starom CRM: klienti, nehnuteľnosti (nábory) a dopyty, s dôvodom, prečo sa niečo nenačítalo.
1. V SQL Editore Rozie (staging alebo prod) spusti a ulož výsledok ako `import-data/rozia-ids.csv` (mimo repa, len id a e-mail zamestnanca):
```sql
select 'clients' as entity, c.source_id, lower(s.email) as broker_email from clients c left join staff s on s.id = c.owner_id where c.source = 'najbyvanie-import'
union all select 'mandates', m.source_id, lower(s.email) from mandates m left join staff s on s.id = m.broker_id where m.source = 'najbyvanie-import'
union all select 'inquiries', i.source_id, lower(s.email) from buyer_inquiries i left join staff s on s.id = i.broker_id where i.source = 'najbyvanie-import';
```
2. `node scripts/porovnanie-crm2.mjs --dir import-data --rozia import-data/rozia-ids.csv` (voliteľne `--list-ids` vypíše id chýbajúcich záznamov, `--json súbor` uloží výsledok). Návratový kód 0 = zhoda, 1 = rozdiel.
3. Stĺpce: v starom CRM, má sa načítať, v Rozii, chýba (malo sa načítať, nie je), navyše (v Rozii je, v exporte nie), iný maklér (záznam je, ale u iného makléra, napr. po ručnom pridelení), dôvody nenačítania (zmazaný, zrušený, bez väzby na klienta, klient sa nenačítal, bez makléra).
Obchody (transakcie) pribudnú, keď bude známa štruktúra tabuľky `transactions`.

## Obchody a spárovanie s Inzerátmi (24. 12. 2026)
- `--transactions transactions.csv [--transaction-types transactions_types.csv]` pridá do dry-runu počty obchodov podľa makléra: uzavreté (`closed` ako príznak alebo dátum) a súčet `sale_count`. Obchody sa **nevkladajú** do Rozie, slúžia na kontrolu ručne nahratých minulých predajov (`staff_profiles.past_closed_cases`, 0069), takže sa nič nezráta dvakrát. Provízie a sumy sa nečítajú.
- Nehnuteľnosti v crm2 nemajú makléra (`agent_id = 0`) ani väzbu na klienta. Záložná cesta: spárovať ich s Inzerátmi v Rozii podľa `object_id` alebo čísla v `url` (`/detail/<ID>/`). V SQL Editore Rozie ulož ako `import-data/rozia-listings.csv`: `select source_id, lower(s.email) as broker_email from crm_listings l left join staff s on s.id = l.broker_id where l.source = 'realitynb';` a spusti dry-run s `--listings` (alebo súbor v `--dir`). Vypíše, koľko nehnuteľností sa spárovalo a ktorý maklér ich má v Rozii. Nehnuteľnosť sa tým maklérovi nezaloží ako nábor (nábor vyžaduje klienta), len sa overí, že jeho inzeráty v Rozii zodpovedajú starému CRM.

## Import zo zálohy originálneho CRM (24. 12. 2026)
- Záloha originálu (mysqldump) sa prevedie na CSV príkazom `node scripts/crm1-dump-to-csv.mjs <dump.sql> <priečinok mimo repa alebo import-data/>`. Berú sa len povolené stĺpce (bez hesiel, provízií, poznámok, dokladov, stĺpca `data`). Potom ide dry-run ako vyššie (`--dir`, `--transactions`).
- **crm2 má prečíslované id** (rovnaké id = iný človek; v klientoch sedí len pár id). Preto sa id z originálu nikdy nepárujú s `source_id` v Rozii. Totožnosť klienta = normalizovaný telefón a e-mail (`scripts/lib/najbyvanie-identity.mjs`, `matchClients`); Rozia sa dá porovnať aj len skrátenými odtlačkami SHA-256, bez osobných údajov. Záznamy z originálu sa majú zakladať s iným `source` (nie `najbyvanie-import`), inak by sa zamiešali.
- Pri 24. 12. zálohe: 93 klientov z originálu je už v Rozii (nový ani jeden), dopyty tiež. Najnovší záznam v originálne je z 24. 11. Nehnuteľnosti (163) a obchody (258) v Rozii chýbajú.
- Obchody: sú v nich aj bonusy a mentorstvo; za predaj sa berú len riadky typu Provízia (`closed` je dátum, `sale_count` 0/0,5/1). Čísla sa s ručne nahratými minulými predajmi (0069) nezhodujú, preto sa nič neprepisuje.
