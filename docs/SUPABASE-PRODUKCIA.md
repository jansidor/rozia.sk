# Ostrý Supabase pre rozia.sk (krok za krokom)

Postup na založenie produkčného Supabase projektu. Stav k 5. 12. 2026: existuje len staging `rozia-staging`, ostrý projekt ešte nie.
Všetky kroky robí majiteľ (alebo ich schváli). **Heslá a kľúče sa nikdy nepíšu do repa, PR ani chatu**: databázové heslo do správcu hesiel,
kľúče rovno do Vercelu, API kľúč Resendu rovno do Supabase.

Časový odhad: 1 až 2 hodiny bez čakania na DNS pre Resend.

## 0. Predpoklady
- [ ] Rozhodnutie o pláne: **Pro** (7 dní denných záloh, projekt sa nepozastavuje). Free sa po nečinnosti pozastaví a zálohy nemá, na ostrú prevádzku nestačí.
- [ ] Repo lokálne aktuálne (`git pull`), Node 22 (`node -v`), `npm ci` (kvôli nahratiu šablón).
- [ ] Šablóny v `C:\Agent\crm2\sablony-import` (pripravené `.docx`, 84 súborov). `.doc` znova neprevádzať, zmenil by sa kontrolný súčet.

## 1. Založenie projektu
1. supabase.com → organizácia **najbyvanie** → New project.
2. Názov `rozia-prod`, región **Central EU (Frankfurt) eu-central-1** (rovnako ako Vercel funkcie `fra1`).
3. Database Password: vygenerovať (Generate a password), uložiť do správcu hesiel. Nikam inam.
4. Plán Pro (ak organizácia ešte nie je na Pro, Billing → Upgrade). Compute stačí najmenší.
5. Ak formulár ponúka voľby Data API: **Data API zapnuté** (aplikácia volá tabuľky a funkcie cez REST). Schéma `public`.
6. Počkaj, kým je projekt „Healthy“. Zapíš si **ref projektu** (časť adresy `https://<ref>.supabase.co`), ref nie je tajný.

## 2. Migrácie (jeden zlúčený SQL)
1. Lokálne v repe vygeneruj zlúčený súbor (mimo repa, nič sa nepripája k databáze):
   ```bash
   node scripts/bundle-migrations.mjs --seed --bucket --out ../rozia-prod-0001-0017.sql
   ```
   Obsahuje migrácie `0001` až `0017` v poradí, pobočky a okresy (`supabase/seed/branches.sql`) a privátny bucket `crm-templates`.
   Celé beží v jednej transakcii: pri chybe sa nezapíše nič. Poistka zastaví spustenie, ak databáza už tabuľky Rozie má.
2. Supabase → SQL Editor → New query → vlož **celý** obsah súboru → Run. Pri varovaní „destructive operations“ potvrď Run query
   (ide o `drop trigger/policy if exists`, v prázdnej databáze nič nemaže).
3. Úspech = výsledok `MIGRÁCIE 0001–0017 OK`. Kontrola:
   ```sql
   select count(*) from branches;                                    -- 4
   select id, public from storage.buckets where id = 'crm-templates'; -- 1 riadok, public = false
   ```
4. Ak editor odmietne taký dlhý text, vygeneruj dve časti a spusti ich po sebe:
   `--od 0001 --do 0008 --out ../prod-a.sql` a `--od 0009 --do 0017 --seed --bucket --out ../prod-b.sql`.
5. Budúce migrácie (`0018` a ďalej) sa spúšťajú po jednej, rovnako ako na stagingu (najprv staging, potom produkcia).

**Na produkcii nikdy nespúšťaj** `supabase/tests/bootstrap_local.sql` ani `supabase/seed/staging_staff.sql`.

## 3. Testy oprávnení
Testy bežia v transakcii a na konci ROLLBACK, v databáze nič neostane. Spusti v SQL Editore po jednom `supabase/tests/rls_crm.sql`,
`rls_crm_2.sql` až `rls_crm_15.sql`. Editor nezobrazí NOTICE, preto pred spustením nahraď posledný riadok `rollback;` za
`select 'PRESLI'; rollback;`. Výsledok `PRESLI` = test prešiel, červená chyba s číslom testu = neprešiel (vtedy ďalej nepokračuj a pošli chybu).

## 4. Pravidlá dokumentov a šablóny
1. **Súbory do Storage** (lokálne, kľúče len v prostredí terminálu, nikdy v súbore v repe). PowerShell:
   ```powershell
   $env:NEXT_PUBLIC_SUPABASE_URL = "https://<ref>.supabase.co"
   $k = Read-Host "service_role kluc" -AsSecureString
   $env:SUPABASE_SERVICE_ROLE_KEY = [System.Net.NetworkCredential]::new('', $k).Password
   node scripts/seed-templates.mjs "C:\Agent\crm2\sablony-import" --upload --yes-production <ref>
   Remove-Item Env:SUPABASE_SERVICE_ROLE_KEY
   ```
   `--yes-production` musí dostať ten istý ref ako adresa, inak skript nič nenahrá. Očakávané: `Nahrané 73, už existovali 0, chyby 0`.
2. **Riadky šablón**: `node scripts/seed-templates.mjs "C:\Agent\crm2\sablony-import" --sql import-data/sablony.najbyvanie.sql --force`,
   obsah súboru spusti v SQL Editore (rovnaký súbor ako na stagingu, je aj v `/mnt/project-files/rozia/sablony.sql`).
3. **Pravidlá**: `supabase/seed/document_rules_default.sql` v SQL Editore (idempotentné).
4. Kontrola:
   ```sql
   select count(*) from document_templates;                                 -- 73
   select count(*) from storage.objects where bucket_id = 'crm-templates';  -- 73
   select count(*) from document_rules;                                     -- 26 (4 z migrácií + 22 predvolených)
   ```
5. Bucket ostáva **Private** a bez politík (súbory vydáva server podpísaným odkazom na 60 s).

## 5. Authentication
1. **Sign In / Providers**: Email zapnutý, **Allow new users to sign up = vypnuté** (účty zakladá admin pozvánkou). Confirm email nechaj zapnuté.
   Ostatných poskytovateľov (Google, …) nechaj vypnutých.
2. **URL Configuration**:
   - Site URL = `https://rozia-sk.vercel.app` (po spustení domény `https://rozia.sk`), bez lomky na konci.
     Odkazy v pozvánke a pri novom hesle idú na Site URL, preto musí sedieť s produkčnou adresou.
   - Redirect URLs: `https://rozia-sk.vercel.app/**`, neskôr `https://rozia.sk/**` a `https://www.rozia.sk/**`. Náhľady (`*.vercel.app` tímu) sem **nepatria**, tie idú na staging.
3. **Prvý admin**: Authentication → Users → Add user → e-mail a heslo (zadáš sám), „Auto Confirm User“. Potom `supabase/seed/staff_template.sql`
   skopíruj **mimo repa**, vyplň riadok s rolou `admin` a pobočkou `Ružomberok` a spusti. Kontrolný výpis musí ukázať tvoj účet ako `admin`.
   Ďalších kolegov pozývaš z CRM (Tím → Pozvať nového kolegu), až keď funguje SMTP.

## 6. E-maily cez Resend (SMTP)
Bez vlastného SMTP Supabase pošle e-mail len členom tímu projektu, pozvánky a nové heslo by nefungovali.
1. Doména v Resende podľa `docs/OSTRY-START.md` bod 2 (odporúčané `mail.rozia.sk`; dočasne subdoména inej vlastnej domény). Môže to byť tá istá overená doména ako pre staging.
2. Resend → API Keys → Create, **Sending access**, len táto doména. Pre produkciu **vlastný kľúč** (nie kľúč stagingu), aby sa dal zrušiť samostatne.
3. Supabase → Authentication → Emails → SMTP Settings: zapnúť, Host `smtp.resend.com`, Port `465`, Username `resend`, Password = API kľúč
   (vlož rovno z Resendu), Sender `noreply@<doména>`, Sender name `Rozia CRM`.
4. Authentication → Rate Limits: e-maily aspoň 30 za hodinu.
5. Šablóny (Authentication → Emails → Templates), celý obsah súboru:
   - Invite user: predmet „Pozvánka do Rozia CRM“, telo `docs/emaily/pozvanka.html`
   - Reset password: predmet „Nové heslo do Rozia CRM“, telo `docs/emaily/nove-heslo.html`
6. Skúška: na `/crm/login/` „Zabudnuté heslo“ na vlastnú adresu → e-mail príde → „Pokračovať“ → nové heslo → CRM.

## 7. Premenné vo Verceli (projekt `rozia-sk`, prostredie **Production**)
Hodnoty z Supabase → Project Settings → API Keys. Ak projekt ukazuje nové kľúče (`sb_publishable_…`, `sb_secret_…`), použi ich:
publishable namiesto anon, secret namiesto service_role. Inak záložka Legacy API keys (`anon`, `service_role`).

| Premenná | Hodnota | Poznámka |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `https://<ref>.supabase.co` | |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | anon / publishable kľúč ostrého projektu | verejný |
| `SUPABASE_SERVICE_ROLE_KEY` | service_role / secret kľúč ostrého projektu | **Sensitive**, nikdy `NEXT_PUBLIC_` |
| `NEXT_PUBLIC_SITE_URL` | `https://rozia-sk.vercel.app` (neskôr `https://rozia.sk`) | bez lomky na konci |
| `CRON_SECRET` | ostáva súčasná hodnota | Sensitive |
| `NACENIME_WEBHOOK_SECRET` | ostáva súčasná hodnota | Sensitive, webhook z nacenime zapnúť až po kontrole (bod 10) |
| `ROZIA_DEMO_DATA` | `0` | |
| `CRM_TEMPLATES_BUCKET` | nenastavovať | predvolene `crm-templates` |

**Preview** ostáva na stagingu: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` a `SUPABASE_SERVICE_ROLE_KEY` stagingu
(dnes ich má Production, po prepnutí ich treba mať pre Preview, `docs/OSTRY-START.md` bod 5).
Po zmene premenných: Deployments → posledné produkčné nasadenie → Redeploy.

Pozor: v okamihu Redeploy produkcia prestane čítať staging. Údaje zo stagingu (testovacie nábory, QA účty) sa do ostrého projektu **neprenášajú**.

## 8. Zálohy
1. Database → Backups: over, že sa zobrazujú denné zálohy (prvá do 24 h od založenia).
2. PITR (obnova k ľubovoľnej sekunde) je platený doplnok Pro (Add-ons). Odporúčam ho zapnúť, keď v CRM budú skutočné nábory;
   so zapnutým PITR Supabase denné zálohy už nerobí, PITR ich nahrádza.
3. Skúška obnovy raz po štarte: Database → Backups → Restore to a new project (vznikne samostatný projekt, ostrý sa nemení),
   over `select count(*) from document_templates;` a projekt potom zmaž.
4. Šablóny v Storage nie sú súčasťou záloh databázy. Originály sú v `C:\Agent\crm2\sablony-import`, nemazať.

## 9. Prepnutie Production Branch na `main`
Postup v `docs/OSTRY-START.md` bod 3 (premenovanie predvolenej vetvy v GitHube na `main`, Vercel → Settings → Git → Production Branch `main`, Redeploy).
Odporúčané poradie: najprv `main`, potom premenné z bodu 7 a jeden Redeploy pre obe zmeny.

## 10. Kontrolný zoznam po štarte
- [ ] SQL Editor: `MIGRÁCIE 0001–0017 OK`, všetky testy `rls_crm*.sql` vrátili `PRESLI`.
- [ ] `branches` 4, `document_templates` 73, objekty v `crm-templates` 73, `document_rules` 26.
- [ ] Bucket `crm-templates` je Private, Storage → Policies pre neho nemá žiadnu politiku.
- [ ] Sign up vypnutý: na `/crm/login/` nie je registrácia a Authentication → Users obsahuje len pozvané účty.
- [ ] Security Advisor: žiadne nové upozornenia okrem zámerných `SECURITY DEFINER` funkcií (`supabase/README.md`, časť Dôležité).
- [ ] Anon kľúč nevie volať `rpc/audit`, `rpc/claim_unassigned`, `rpc/set_financing_status` (REST vráti 401/403 alebo „permission denied“).
- [ ] Vercel: Deployments ukazuje produkčné nasadenie z `main`, stav Ready.
- [ ] `https://rozia-sk.vercel.app` sa načíta, `/crm/` presmeruje na prihlásenie, prihlásenie prvým adminom funguje.
- [ ] CRM: Šablóny → stiahnutie jednej šablóny funguje (overí Storage aj servisný kľúč).
- [ ] CRM: Nový nábor (byt, predaj) → navrhnuté dokumenty sa zobrazia; testovací nábor potom zavri cez „Nedohodli sme sa“.
- [ ] Zabudnuté heslo aj pozvánka kolegovi: e-mail príde od `Rozia CRM`, odkaz vedie na produkčnú adresu.
- [ ] Testovací lead: `node scripts/send-test-lead.mjs https://rozia-sk.vercel.app/api/inbound/nacenime/` → `HTTP 200`,
      potom zmaž testovacie údaje (`docs/PROSTREDIA.md` bod 6). Až potom zapnúť webhook v nacenime.
- [ ] Nasledujúce ráno po 3:17 UTC: Vercel → Cron Jobs, `/api/cron/retention/` vrátil 200.
- [ ] Database → Backups ukazuje prvú dennú zálohu.
- [ ] Preview (PR) stále mieri na staging.

## Návrat
- Aplikácia: Vercel → Production premenné Supabase späť na staging a Redeploy (alebo Promote to Production predchádzajúceho nasadenia).
- Databáza: zlúčený súbor beží v jednej transakcii, pri chybe ostane projekt prázdny. Po úspešnom behu sa nič nevracia;
  ak treba začať odznova, kým v ňom nie sú skutočné údaje, projekt zmaž a založ nový.
