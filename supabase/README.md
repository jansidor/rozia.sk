# Supabase (región eu-central-1, Frankfurt)

Nový (ostrý) projekt: všetky migrácie naraz cez `node scripts/bundle-migrations.mjs --seed --bucket --out <súbor mimo repa>`, postup v `docs/SUPABASE-PRODUKCIA.md`.
Existujúci projekt (staging): migrácie po jednej v poradí nižšie.

## Poradie spustenia (SQL Editor, jeden súbor po druhom)

1. `migrations/0001_public_web.sql`: verejný web (makléri, ponuky, predaje, leady).
2. `migrations/0002_crm_core.sql`: CRM jadro (pobočky, zamestnanci, klienti, ocenenia, nábory, financovanie, dokumenty, audit, RLS).
3. `migrations/0003_hardening.sql`: spevnenie: pohľad `comparables` už nie je verejný, kontroly rolí bezpečné voči NULL, záložné pobočky.
4. `migrations/0004_hardening_handoff.sql`: oprava práv na funkcie (audit už nie je volateľný zvonka), ochrana stĺpcov ocenení,
   Nepridelené aj bez pobočky, kontakt Financií len pri nábore, odovzdanie kolegovi, dostupnosť makléra.
5. `migrations/0005_lifecycle.sql`: archív nedohodnutých náborov s obnovením a anonymizáciou po 24 mesiacoch, vrátený klient
   (zhoda od 80 %), pridelenie ocenení (ručne admin, automatické striedanie pripravené a vypnuté), návrh dokumentov, číselník obcí.
6. `migrations/0006_inbound.sql`: príjem leadov z nacenime (uloženie surovej udalosti, vytvorenie klienta a ocenenia, pobočka podľa obce, opakovanie a čistenie).
7. `migrations/0007_retention.sql`: uchovávanie údajov podľa zásad (neaktívne leady 24 mesiacov, dopyty z webu 12 mesiacov, audit 36 mesiacov) a `run_retention()`.
8. `migrations/0008_create_mandate.sql`: vytvorenie náboru z ocenenia (`create_mandate_from_valuation`).
9. `seed/branches.sql`: 4 pobočky, záložná pobočka a okresy (bezpečné aj na produkcii, idempotentné).
10. Len staging: `seed/staging_staff.sql`: pobočky a role pre testovacie účty `admin@`, `makler@`, `financie@test.rozia.sk`
   (účty najprv vytvor v Authentication → Users s „Auto Confirm User“).
11. `tests/rls_crm.sql`, `rls_crm_2.sql` (po 0004), `rls_crm_3.sql` (po 0005), `rls_crm_4.sql` (po 0006), `rls_crm_5.sql` (po 0007) a `rls_crm_6.sql` (po 0008): testy oprávnení a pravidiel. Všetko beží v transakcii a vráti sa (ROLLBACK), úspech = výsledok `VŠETKY TESTY PRESLI`.

## Dôležité

- `SUPABASE_SERVICE_ROLE_KEY` je len serverový kľúč (zápis leadov a čítanie `comparables` pre odhad ceny). Nikdy nie `NEXT_PUBLIC_`.
- Po 0003 verejný (anon) kľúč pohľad `comparables` nečíta: bez servisného kľúča na serveri odhad ceny nemá z čoho počítať
  a web ponúkne „ocenenie maklérom“.
- Tabuľky CRM nemajú žiadnu verejnú politiku; web ich nikdy nečíta anonymne.
- Supabase Security Advisor upozorní na funkcie `SECURITY DEFINER` (`app_role`, `claim_unassigned`, `set_financing_status`, …).
  Sú zámerné, majú pevný `search_path`, kontrolu roly a odobraté práva pre verejnosť (testy `A9`, `E2`–`E4`, `G7`).

## Lokálne overenie bez Supabase

Migrácie aj testy sa dajú pustiť na obyčajnom Postgrese 16 so simuláciou rolí `anon`, `authenticated`, `service_role`
a schémy `auth` (`auth.uid()`, `auth.role()`, `auth.users`). Takto boli overené pred odovzdaním.

## Testy bez Supabase (lokálne a v CI)

`tests/bootstrap_local.sql` vytvorí na obyčajnom Postgrese 16 role `anon`, `authenticated`, `service_role`, schému `auth` a rovnaké predvolené
práva ako Supabase. Potom pusti migrácie v poradí a testy (`.github/workflows/ci.yml` robí presne toto). Nikdy ho nespúšťaj na Supabase.

```bash
createdb rozia_test
psql -v ON_ERROR_STOP=1 -q -d rozia_test -f supabase/tests/bootstrap_local.sql
for f in supabase/migrations/*.sql; do psql -v ON_ERROR_STOP=1 -q -d rozia_test -f "$f"; done
for f in supabase/tests/rls_crm*.sql; do psql -v ON_ERROR_STOP=1 -q -d rozia_test -f "$f"; done
```

Simulácia nenahrádza skúšku na skutočnom Supabase. Po nasadení na staging spusti oba testy v SQL Editore a ručne over, že
verejný (anon) kľúč nevie volať `rpc/audit`, `rpc/claim_unassigned` ani ďalšie funkcie CRM (odpoveď 401/403 alebo „permission denied“).

## Opravy z nezávislej kontroly (0009)
Maklér po „Vziať si“ vidí kontakt klienta (vlastníka klienta nastaví `claim_unassigned`). `link_returning_client` neprevezme klienta s aktívnym alebo predaným nábor iného makléra.
Na ocenení maklér priamo mení len `status` (nie `client_id`). Na nábore maklér priamo mení len názov, adresu, parcelu, LV, výmeru, cenu a províziu (spúšťač `guard_mandate_columns`);
nábor vzniká cez `create_mandate_from_valuation`, životný cyklus mení `close_mandate_unagreed`, `restore_mandate`, `handoff_mandate`; priamo vkladať a mazať smie len admin.

## Správa tímu a prepínač pridelenia (0010)
`set_assignment_mode` (admin prepne fázu 1 ručne / fázu 2 striedavo), `admin_add_staff` (zápis pozvaného účtu do `staff`) a `admin_set_staff`
(rola, pobočka, dostupnosť, vypnutie účtu). Všetko len pre admina a so záznamom v audite. Admin si nezníži rolu ani nevypne účet sám
a v systéme ostane aspoň jeden aktívny admin. Testy: `tests/rls_crm_8.sql` (po 0010), úspech = `VŠETKY TESTY 0010 PRESLI`.

## Šablóny, varianty a import klientov (0011)
`document_templates.family` a `variant_label` (varianty jednej zmluvy), `document_rules.stage` (nábor / rezervácia / po predaji),
stĺpce firmy a `import_batch_id` na `clients`, a nová verzia `suggest_documents` (rovnaké výstupné stĺpce, pravidlo môže odkazovať na rodinu).
Predvolené pravidlá: `supabase/seed/document_rules_default.sql` (spúšťa sa ručne). Import: `docs/crm2-import.md`.
Testy: `tests/rls_crm_9.sql`, úspech = `VŠETKY TESTY 0011 PRESLI`.

## Nový nábor bez ocenenia (0012)
`create_mandate_manual` (tlačidlo „Nový nábor“: byt / dom / pozemok, predaj / prenájom, klient) a `set_mandate_type` (zmena typu v detaile náboru).
Maklér aj admin zakladá nábor na seba; klient s rovnakým telefónom alebo e-mailom u toho istého makléra sa použije znova. Dokumenty sa priradia
podľa typu a transakcie cez `document_rules` a `suggest_documents` (0011), teda podľa knižnice šablón z crm2.
Testy: `tests/rls_crm_10.sql`, úspech = `VŠETKY TESTY 0012 PRESLI`.

## Pracovné listy a päť typov (0013)
Nový nábor ponúka byt, dom (vila, chata), pozemok, komerčný priestor a stavbu (`manual_property_type`). Pracovný list je tabuľka `mandate_worksheets`
(jeden JSON na nábor a druh, čítanie maklér svojho náboru a admin, Financie nie). Zapisuje sa len cez `save_worksheet` (aktívny nábor, max 32 kB, audit).
Tvar polí je v `lib/crm/worksheets.ts` (podľa šablón pracovných listov NajBývania). Pri anonymizácii náboru sa listy zmažú.
Testy: `tests/rls_crm_11.sql`, úspech = `VŠETKY TESTY 0013 PRESLI`.

## 7 krokov obchodu (0014)
`mandates.deal_step` (1 až 7, predvolene 1) a `deal_step_at`; tabuľka `deal_checks` (odškrtnuté doklady ku kroku, kľúče položiek sú v `lib/crm/deal.ts`).
Krok mení `set_deal_step` (maklér o jeden dopredu/dozadu, admin ľubovoľne, len aktívny nábor, audit), doklady `set_deal_check`. Priamy zápis
do `deal_step` zastaví `guard_mandate_columns`, do `deal_checks` nemá nikto právo. Čítanie: maklér svojho náboru a admin, Financie nie.
Testy: `tests/rls_crm_12.sql`, úspech = `VŠETKY TESTY 0014 PRESLI`.

## Pravidlo pre nové funkcie
Každá nová funkcia v schéme `public` dostane hneď `revoke all on function ... from public, anon, authenticated;` a `grant execute ... to authenticated`
len ak ju má volať prihlásený používateľ (a vo vnútri si kontroluje rolu). Test N9 zlyhá, ak nejaká funkcia ostane volateľná anonymom.

## Funkcie pre aplikáciu a pre server (0005)
Prihlásený používateľ (kontrolu roly robí funkcia): `close_mandate_unagreed(nábor, dôvod)`, `restore_mandate(nábor)`,
`returning_client_check(ocenenie)`, `link_returning_client(ocenenie, klient, obnovený_nábor)`, `assign_valuation(ocenenie, maklér, poznámka)` (len admin),
`suggest_documents(nábor)`, `branch_for_municipality(obec, okres)`.
Len server (service role, nie prihlásený používateľ): `auto_assign_valuation(ocenenie)` (volá po uložení nového ocenenia; robí niečo len keď
`app_settings.assignment_mode = 'round_robin'`) a `anonymize_archived(mesiace)` (naplánovaná úloha, napr. denne). Súbory, ktoré treba zmazať vo Storage,
zapisuje databáza do `storage_cleanup`; server ich maže a nastaví `done_at`.
Nastavenia (`app_settings`): `assignment_mode` (`manual` / `round_robin`), `archive_retention_months` (24), `return_match_threshold` (0.8). Mení admin.
Ocenenie z nacenime má do `valuations.payload` ukladať adresu pod kľúčom `adresa`, inak sa pri vrátenom klientovi adresa neporovnáva.

## Príjem leadov z nacenime (0006 a route)
Adresa pre `NACENIME_LEAD_WEBHOOK` v nacenime: `https://<doména rozia>/api/inbound/nacenime/` **s lomkou na konci**. Web má zapnuté `trailingSlash`; bez lomky
príde presmerovanie 308, ktoré nacenime nenasleduje, a doručenie by zlyhávalo (overené na bežiacom serveri).
Route (`app/api/inbound/nacenime/route.ts`) overí podpis zo surového tela (`lib/webhook.ts`, zhoda s PHP v nacenime overená testovacím vektorom), potom zavolá databázovú
funkciu `ingest_nacenime_event`. Odpovede: 200 uložené (aj keď spracovanie skončilo chybou: udalosť ostane v `inbound_events` so stavom `error`), 401 zlý podpis,
400 zlé telo alebo ID udalosti, 413 príliš veľké, 500 databáza nedostupná (nacenime doručenie zopakuje), 503 chýba nastavenie.
Funkcie len pre server (service role): `process_inbound_event`, `ingest_nacenime_event`, `retry_inbound_errors()` (chybné udalosti po oprave príčiny) a
`scrub_inbound_events(dni)` (po spracovaní vymaže z udalosti osobné údaje, predvolene po 30 dňoch; pustiť z naplánovanej úlohy).
Chybné udalosti sleduj: `select event_id, error, received_at from inbound_events where status = 'error'`.

## Uchovávanie údajov (0007 a denná údržba)
Zverejnené zásady ochrany osobných údajov sľubujú lehoty a tá databáza ich vynucuje. `run_retention()` (len server) denne: anonymizuje nedohodnuté nábory po 24 mesiacoch od
ukončenia (`anonymize_archived`), anonymizuje leady z nacenime bez spolupráce po 24 mesiacoch od zadania (`anonymize_stale_leads`), čistí telá prijatých udalostí po 30 dňoch,
maže dopyty z webu po 12 mesiacoch a audit po 36 mesiacoch. Lehoty sú v `app_settings` (`archive_retention_months`, `lead_retention_months`, `web_lead_retention_months`,
`audit_retention_months`, `inbound_scrub_days`); **ak ich zmeníš, zmeň aj zásady na webe**. Funkciu spúšťa Vercel Cron (`vercel.json`, route `/api/cron/retention/`,
tajomstvo `CRON_SECRET`). Bez nastaveného `CRON_SECRET` sa údržba nespustí, preto ho nastav pred zapnutím prenosu leadov.
Súbory vo Storage na zmazanie sú zatiaľ len vo fronte `storage_cleanup` (Storage s dokumentmi ešte nie je nasadený); výsledok údržby ukazuje počet čakajúcich súborov.

## CRM aplikácia (`/crm/`)
Interná aplikácia v tom istom projekte, oddelená od verejného webu: vlastný koreňový layout (`app/crm/layout.tsx`), neindexuje sa (`noindex`, `robots.txt`), cesty `/crm/…`.
Prihlásenie e-mailom a heslom cez Supabase Auth (relácia v httpOnly cookies, `@supabase/ssr`). `proxy.ts` obnoví reláciu a neprihláseného pošle na `/crm/login/`.
Oprávnenia vynucuje databáza (RLS a funkcie z migrácií); menu podľa roly je len pohodlie.

| Obrazovka | Rola | Čo robí |
|---|---|---|
| `/crm/` | všetci | prehľad s počtami |
| `/crm/ocenenia/` | maklér | moje pridelené ocenenia s kontaktom klienta |
| `/crm/nepridelene/` | maklér | Nepridelené, tlačidlo „Vziať si“ (`claim_unassigned`, limit 1 za 24 h) |
| `/crm/nabory/` | maklér, admin | zoznam náborov (maklér vlastné, admin všetky) |
| `/crm/pridelenie/` | admin | ocenenia na pridelenie, výber makléra (`assign_valuation`), navrhnutá pobočka |
| `/crm/financovanie/` a `/crm/financovanie/<id>/` | financie, admin | zoznam náborov, kontakt klienta (`finance_view_client`, zapisuje sa do auditu), stav financovania, poznámky |

Detail ocenenia (`/crm/ocenenia/<id>/`): údaje z kalkulačky, panel „Klient sa možno vrátil“ (obnoviť pôvodný nábor alebo nový nábor pre klienta) a tlačidlo „Vytvoriť nábor“ (`create_mandate_from_valuation`, migrácia 0008).
Detail náboru (`/crm/nabory/<id>/`): úprava údajov, navrhnuté dokumenty, poznámky (aj poznámky k financovaniu), odovzdanie kolegovi, „Nedohodli sme sa“ (archív) a obnova z archívu.
Zatiaľ chýba: knižnica šablón a vyplnenie dokumentov (po prevzatí šablón z duplikátu).
Vyskúšanie na testovacom Supabase: vo Verceli (Preview) nastav `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, otvor `/crm/` a prihlás sa testovacím účtom (admin, maklér, financie zo seedu).

## LV k náboru a zmluva o sprostredkovaní (0015)

`mandate_lv`: popis nehnuteľnosti z listu vlastníctva uložený pri nábore „Z LV“ (číslo LV, okres, obec, k. ú., parcely, stavby, byty a podiely). Vlastníci, rodné čísla ani ťarchy sa neukladajú, `save_mandate_lv()` ich odmietne. Číta maklér náboru a admin, zapisuje sa len cez funkciu, pri anonymizácii náboru sa zmaže.
`log_contract_generated()`: každé stiahnutie vyplnenej zmluvy o sprostredkovaní (`/crm/nabory/<id>/zmluva/`) ide do auditu ako `document.generated`. Súbor sa nikde neukladá.
Testy: `tests/rls_crm_13.sql`, úspech = `VŠETKY TESTY 0015 PRESLI`.

## Potvrdenie uzavretého obchodu (0016)

`mandates.closed_at`. `close_deal(mandát, doklady[])`: maklér náboru alebo admin, len aktívny nábor v 7. kroku a len ak sú všetky poslané doklady v `deal_checks` (zoznam posiela aplikácia, `ALL_CHECK_KEYS` v `lib/crm/deal.ts`). Nábor prejde do stavu `predany` s dátumom uzavretia, v zozname má zelenú fajku. `reopen_deal` vráti obchod do aktívnych, smie len admin. Obe akcie sú v audite.
Testy: `tests/rls_crm_14.sql`, úspech = `VŠETKY TESTY 0016 PRESLI`.

## Zámok uzavretého náboru (0017)

Maklér mení údaje náboru priamym zápisom len kým je nábor aktívny (`guard_mandate_columns`); admin aj neskôr.
Testy: `tests/rls_crm_15.sql`, úspech = `VŠETKY TESTY 0017 PRESLI`.

## Provízie (0018)

`deal_commissions`: admin zapíše províziu uzavretého obchodu (`record_commission`) a výplatu (`set_commission_paid`), maklér vidí len svoje. Podiel makléra 60 / 70 % počíta databáza.
Testy: `tests/rls_crm_16.sql`, úspech = `VŠETKY TESTY 0018 PRESLI`.

## Financovanie cez nás (0019)

`mandates.financing_wanted`, mení sa len cez `set_financing_wanted` (maklér svoj aktívny nábor, admin ktorýkoľvek), zmeny idú do auditu.
Testy: `tests/rls_crm_17.sql`, úspech = `VŠETKY TESTY 0019 PRESLI`.

## Povolené polia LV a limit formulárov webu (0020)

`save_mandate_lv` prijme len známe polia popisu nehnuteľnosti a odmietne text, ktorý vyzerá ako rodné číslo. `form_throttle_hit` (len server) obmedzuje odoslania formulárov z jednej IP adresy; ukladá sa len HMAC adresy.
Testy: `tests/rls_crm_18.sql`, úspech = `VŠETKY TESTY 0020 PRESLI`.

## Denník pohybov provízií (0021)

`commission_ledger` zapisuje len trigger nad `deal_commissions`. Maklér vidí svoje riadky, admin všetky, Financie nič.
Testy: `tests/rls_crm_19.sql`, úspech = `VŠETKY TESTY 0021 PRESLI`.

## Faktúry a dobropisy (0022)

Vystavovateľ faktúr (`billing_entities`) má platnosť od-do a jeho snímka ostáva na každej faktúre. Od 0041 môže platiť viac vystavovateľov naraz (rôzne IČO), pri faktúre sa vyberá (`issue_invoice(p_mandate, p_description, p_entity)`), každý má vlastný rad FA a DB a číslo je jedinečné len u vystavovateľa. Údaje vystavovateľa (IČO, DIČ, IBAN) sa zadávajú v CRM (Financie → Faktúry), nie v migrácii ani v kóde.
Ostrú faktúru `issue_invoice` nevystaví, kým chýba DIČ alebo IBAN. DPH 23 % sa účtuje len s IČ DPH a od `vat_payer_from`. Vystavená faktúra je nemenná, oprava = dobropis (`request_credit`, `decide_credit`).
Polia pre UBL/Peppol sú pripravené (fáza F2). Testy: `tests/rls_crm_20.sql`, úspech = `VŠETKY TESTY 0022 PRESLI`.

## Faktúry makléra (0023)

Maklér nahrá PDF vlastnej faktúry k obchodu so zaúčtovanou províziou (`register_broker_invoice`), admin ju prijme alebo vráti s dôvodom (`review_broker_invoice`).
Súbor je v súkromnom bucket-e `crm-broker-invoices` (bez politík, nahráva a podpisuje ho server), cesta začína ID makléra. Bucket vytvorí `bundle-migrations.mjs --bucket`; na existujúcom projekte ho treba vytvoriť ručne (Storage → New bucket, Private).
Testy: `tests/rls_crm_21.sql`, úspech = `VŠETKY TESTY 0023 PRESLI`.
