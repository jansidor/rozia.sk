# Prostredia: testovací Supabase (staging) a Vercel preview

Návod pre majiteľa. Žiadne kľúče sa nepíšu do repa ani do chatu. Hodnoty patria do `.env.local` (necommitovať) a do Vercelu.

## 1. Testovací Supabase projekt
1. supabase.com → New project. Región **eu-central-1 (Frankfurt)**. Názov napr. `rozia-staging`. Silné databázové heslo ulož do správcu hesiel.
2. Authentication → Sign In / Providers: Email zapnutý, **Allow new users to sign up = vypnuté** (účty zakladá admin). Overené na stagingu 2. 12. 2026.
3. SQL Editor: spusti po jednom súbore `supabase/migrations/0001` až `0021` (na existujúcom stagingu stačí doplniť chýbajúce), potom `supabase/seed/branches.sql` (pobočky a okresy) a testy `supabase/tests/rls_crm.sql` až `rls_crm_21.sql`.
   `bootstrap_local.sql` na Supabase **nespúšťaj**. Každý test končí výsledkom „VŠETKY TESTY … PRESLI“.
4. Authentication → Users → Add user (Auto Confirm User): `admin@test.rozia.sk`, `makler@test.rozia.sk`, `financie@test.rozia.sk`.
   Potom spusti `supabase/seed/staging_staff.sql` (role testovacích účtov). Kontrola: výsledok má 3 riadky.
5. Ručná kontrola práv: s verejným (anon) kľúčom skús `rpc/audit`, `rpc/claim_unassigned`, `rpc/set_financing_status` (REST). Všetky musia zlyhať.
6. Settings → API: skopíruj Project URL, `anon` kľúč a `service_role` kľúč (ten je tajný, nikdy `NEXT_PUBLIC_`).

## 2. Premenné prostredia (len názvy)
`NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `NACENIME_WEBHOOK_SECRET` (a pri výmene `NACENIME_WEBHOOK_SECRET_PREVIOUS`), `CRON_SECRET`, `ROZIA_DEMO_DATA` (staging 0 alebo 1, produkcia vždy 0), voliteľne `CRM_TEMPLATES_BUCKET` (predvolene `crm-templates`).
Tajomstvo webhooku zadáva človek sám priamo vo Verceli (rovnaká hodnota ako `NACENIME_LEAD_WEBHOOK_SECRET` v `shared/.env` nacenime); formát popisuje `docs/WEBHOOK.md` v repe nacenime. Adresa webhooku končí lomkou: `https://<doména>/api/inbound/nacenime/`.

## 3. Vercel
1. Projekt napoj na repo, vetvy a pull requesty dostanú Preview prostredie.
2. Settings → Environment Variables: premenné z bodu 2 nastav **pre Preview** hodnotami zo stagingu, **pre Production** až s ostrým projektom.
3. Najprv nasaď kód a nastav `SUPABASE_SERVICE_ROLE_KEY`, až potom spusti migráciu `0003` na databáze (inak odhad ceny prestane fungovať).

## 4. Ostrá produkcia (až po rozhodnutí majiteľa)
- Supabase plán so zálohami (Pro, PITR) a overené obnovenie zálohy.
- Rovnaké migrácie v poradí, potom testy. Seed zo stagingu sa v produkcii **nespúšťa**.
- Zásady ochrany osobných údajov a údaje firmy na webe (pozri `lib/site.ts`).

## 5. Denná údržba (uchovávanie údajov)
Vercel Cron volá denne `/api/cron/retention/` (vercel.json). Nastav vo Verceli `CRON_SECRET` (min. 16 znakov, `openssl rand -hex 32`); Vercel ho pošle v hlavičke
`Authorization: Bearer ...`. Údržba maže a anonymizuje podľa zverejnených zásad ochrany osobných údajov. Po prvom nasadení skontroluj v Vercel → Cron Jobs, že úloha prebehla.

## 6. Skúška príjmu leadov bez zapnutia skutočného webhooku
Po nasadení a nastavení `NACENIME_WEBHOOK_SECRET` pošli testovací lead (vymyslené údaje, id od 900 000 000):

```bash
NACENIME_WEBHOOK_SECRET=<rovnaké tajomstvo ako vo Verceli> node scripts/send-test-lead.mjs https://<doména>/api/inbound/nacenime/
```
Očakávaná odpoveď `HTTP 200` a `{"status":"processed"}`. Ocenenie sa objaví v CRM v Nepridelených alebo na pridelenie (podľa obce Ružomberok a nastavenia `assignment_mode`).
Zmazanie testovacích údajov (SQL Editor): `delete from valuations where source = 'nacenime' and source_id::bigint >= 900000000; delete from clients where source = 'nacenime' and source_id::bigint >= 900000000; delete from inbound_events where source = 'nacenime' and event_id ~ '^nacenime-lead-9\d{8}$';`

## 7. Skutoční zamestnanci
Odporúčaný spôsob (po migrácii 0010): admin v CRM → **Tím → Pozvať nového kolegu** (meno, e-mail, rola, pobočka). Kolega dostane e-mail,
klikne na odkaz a nastaví si heslo. Rola, pobočka, dostupnosť a vypnutie účtu sa menia tamtiež; zmeny idú do auditu.
Pozvánky potrebujú `SUPABASE_SERVICE_ROLE_KEY` vo Verceli (používa sa len na odoslanie pozvánky, až po overení roly admina).

Prvého admina (alebo pri probléme s e-mailom) založíš ručne: Authentication → Users, rolu a pobočku nastaví šablóna
`supabase/seed/staff_template.sql` (vyplň mimo repa, v repe nech len šablónu).

## 8. E-maily pozvánky a obnovy hesla (Supabase → Authentication → Emails)
Supabase dovolí šablóny upraviť **až po nastavení vlastného SMTP** a vstavaný e-mail posiela len členom tímu Supabase projektu.
Bez SMTP preto pozvánky ani obnova hesla nefungujú. Postup (SMTP cez Resend):
1. resend.com → Domains → Add domain (doména musí mať DNS, napr. `rozia.sk` po registrácii), región EU. Pridaj DNS záznamy, ktoré Resend ukáže, a klikni Verify.
2. Resend → API Keys → Create, oprávnenie „Sending access“, len táto doména.
3. Supabase → Authentication → Emails → SMTP Settings: Host `smtp.resend.com`, Port `465`, Username `resend`, Password = API kľúč z Resendu (zadáva človek sám),
   Sender email `noreply@<doména>`, Sender name `Rozia CRM`.
4. Šablóny (obsah je v repe, skopíruj celý súbor):
   - **Invite user**: predmet „Pozvánka do Rozia CRM“, telo `docs/emaily/pozvanka.html`
   - **Reset password**: predmet „Nové heslo do Rozia CRM“, telo `docs/emaily/nove-heslo.html`
   - **Confirm sign up**: predmet „Potvrďte e-mail do Rozia CRM“, telo `docs/emaily/potvrdenie-registracie.html`
   - **Magic link**: predmet „Prihlásenie do Rozia CRM“, telo `docs/emaily/magicky-odkaz.html`
   - **Change email address**: predmet „Potvrďte novú e-mailovú adresu“, telo `docs/emaily/zmena-emailu.html`
5. Authentication → URL Configuration: Site URL = adresa nasadenia (napr. `https://<projekt>.vercel.app`, neskôr `https://rozia.sk`), bez lomky na konci.

Odkaz v e-maile vedie na `/crm/auth/confirm/`. Kód sa overí až po kliknutí na „Pokračovať“ (POST), aby ho nespotreboval bezpečnostný skener e-mailov.
Bez zmeny šablón (predvolený odkaz `{{ .ConfirmationURL }}`) Supabase pošle človeka na úvodnú stránku webu s tokenom v `#`, nie na nastavenie hesla.
