# Ostrý štart rozia.sk (plán)

Stav k 7. 12. 2026. Kroky, ktoré menia produkciu, DNS alebo posielajú e-maily, robí alebo schvaľuje majiteľ. Hodnoty kľúčov a tajomstiev
sa nikdy nepíšu do repa, PR ani chatu: zadávajú sa priamo do Vercelu, Supabase alebo `shared/.env` na serveri nacenime.

## 1. Čo je hotové
- Vercel projekt `rozia-sk`, produkčná adresa `https://rozia-sk.vercel.app`, nasadzuje sa vetva `claude/eager-edison-tqydun`.
- Staging Supabase `rozia-staging` (Frankfurt): migrácie 0001 až 0018 (0015 a 0016 spustené 4. 12. 2026, 0017 a 0018 5. 12. 2026), testy `rls_crm.sql` až `rls_crm_16.sql` prešli.
  Tabuľky a funkcie z migrácií 0019 až 0021 na stagingu už sú (overené 7. 12. 2026 len čítaním popisu API); beh testov `rls_crm_17.sql` až `rls_crm_19.sql` na stagingu tu zatiaľ nie je zaznamenaný.
- Funkcie Vercelu vo Frankfurte (`vercel.json` → `regions: ["fra1"]`), Node 22 podľa `engines` (rovnako ako CI).
- Knižnica šablón v CRM (menu Šablóny, sťahovanie podpísaným odkazom), postup nahratia v `docs/crm2-import.md`.

## 2. E-maily cez Resend (pozvánky, nové heslo)
Bez vlastného SMTP Supabase pošle e-mail len členom tímu projektu, takže pozvánky kolegov a obnova hesla nefungujú.

**Doména odosielateľa.** Odporúčam subdoménu `mail.rozia.sk` (odosielateľ `noreply@mail.rozia.sk`, meno „Rozia CRM“):
hlavná doména a jej budúca pošta (`info@rozia.sk`) ostanú oddelené od automatických e-mailov. Kým `rozia.sk` nemá DNS,
dá sa dočasne použiť subdoména inej vlastnej domény (napr. `mail.nacenime.sk`) a po spustení rozia.sk ju vymeniť.

**Postup**
1. resend.com → Domains → Add Domain → `mail.rozia.sk`, Region **Ireland (eu-west-1)**.
2. U správcu DNS domény pridaj presne tie záznamy, ktoré ukáže Resend v záložke Records. Typicky:

   | Typ | Názov (host) | Hodnota | Poznámka |
   |---|---|---|---|
   | TXT | `resend._domainkey.mail` | `p=MIGf…` (DKIM, z Resendu) | podpis e-mailov |
   | MX | `send.mail` | `feedback-smtp.eu-west-1.amazonses.com` (priorita 10) | návratky; ak správca DNS pripája doménu, na konci bodka |
   | TXT | `send.mail` | `v=spf1 include:amazonses.com ~all` | SPF pre návratovú adresu |
   | TXT | `_dmarc.rozia.sk` | `v=DMARC1; p=none; rua=mailto:dmarc@rozia.sk` | odporúčané; po mesiaci bez problémov `p=quarantine` |

   Novšie domény môžu v Resende dostať namiesto MX/TXT záznamy typu CNAME. Rozhodujúca je vždy záložka Records.
3. Verify (overenie trvá minúty až hodiny, najviac 72 h).
4. Resend → API Keys → Create: oprávnenie **Sending access**, len doména `mail.rozia.sk`. Kľúč sa zobrazí raz, vlož ho rovno do Supabase.
5. Supabase (staging aj neskôr ostrý projekt) → Authentication → Emails → SMTP Settings: Host `smtp.resend.com`, Port `465`,
   Username `resend`, Password = API kľúč, Sender `noreply@mail.rozia.sk`, Name `Rozia CRM`. Rate limit e-mailov v Auth nastav aspoň na 30 za hodinu.
6. Šablóny e-mailov podľa `docs/PROSTREDIA.md` bod 8, potom skúška: „Zabudnuté heslo“ na vlastnú adresu.

Vercel pre Resend nepotrebuje žiadnu premennú: e-maily posiela Supabase cez SMTP. Aplikácia sama e-maily neposiela.

## 3. Prepnutie produkcie na vetvu `main`
Teraz je predvolená aj produkčná vetva `claude/eager-edison-tqydun`. Cieľ: `main` ako jediná produkčná vetva, ostatné vetvy sú Preview.
1. GitHub → repo → Settings → General → Default branch → premenovať `claude/eager-edison-tqydun` na `main`
   (GitHub presmeruje otvorené PR a staré odkazy, história ostane).
2. Vercel → rozia-sk → Settings → Git → Production Branch: `main`. Hneď potom Deployments → Redeploy posledného nasadenia z `main`.
3. Kontrola: Deployments ukazuje produkčné nasadenie z `main`, `https://rozia-sk.vercel.app` funguje, Cron Jobs ukazuje úlohu retencie.
4. Voliteľne GitHub → Branches → ochrana `main`: povinný PR a zelené CI (job `web` aj `databaza`).
5. Návrat: v kroku 2 vrátiť pôvodnú vetvu, prípadne Promote to Production predchádzajúceho nasadenia.

## 4. Výmena tajomstiev, ktoré sa objavili v chate
Týka sa `NACENIME_WEBHOOK_SECRET` (zdieľané s nacenime) a `CRON_SECRET` (len Vercel). Nové hodnoty sa nikdy nepíšu do chatu.

**CRON_SECRET** (5 minút, nič iné sa nemení)
1. Vercel → Settings → Environment Variables → `CRON_SECRET` → Edit → nová hodnota (`openssl rand -hex 32` alebo správca hesiel, 64 znakov), Sensitive, Production.
2. Redeploy produkcie. Vercel Cron posiela tajomstvo sám, nikde inde sa nezadáva.
3. Kontrola: ráno po 3:17 UTC Vercel → Cron Jobs → posledný beh 200.

**NACENIME_WEBHOOK_SECRET** (bez výpadku vďaka `NACENIME_WEBHOOK_SECRET_PREVIOUS`)
1. Vercel: pridaj `NACENIME_WEBHOOK_SECRET_PREVIOUS` = súčasná hodnota (skopírovať z nacenime `shared/.env`, `NACENIME_LEAD_WEBHOOK_SECRET`).
   Ak webhook z nacenime ešte nie je zapnutý, tento krok vynechaj.
2. Vercel: `NACENIME_WEBHOOK_SECRET` = nová hodnota (min. 32 znakov), Sensitive, Production. Redeploy.
3. Server nacenime: v `shared/.env` nastav `NACENIME_LEAD_WEBHOOK_SECRET` na tú istú novú hodnotu.
4. Skúška: `NACENIME_WEBHOOK_SECRET=<nová> node scripts/send-test-lead.mjs https://rozia-sk.vercel.app/api/inbound/nacenime/` → `HTTP 200`,
   potom zmazať testovacie údaje (`docs/PROSTREDIA.md` bod 6).
5. Zmaž `NACENIME_WEBHOOK_SECRET_PREVIOUS` vo Verceli a Redeploy.

**Ďalšie kľúče na výmenu pri prechode na ostrý Supabase:** `SUPABASE_SERVICE_ROLE_KEY` a anon kľúč budú nové automaticky (nový projekt).

## 5. Preview prostredie
Preview má teraz len `NEXT_PUBLIC_SUPABASE_URL` a `ROZIA_DEMO_DATA`. Aby CRM fungovalo aj na náhľadoch PR, doplň pre Preview
`NEXT_PUBLIC_SUPABASE_ANON_KEY` a `SUPABASE_SERVICE_ROLE_KEY` stagingu. Kým Production mieri na staging, sú to rovnaké hodnoty.

## 6. Pred ostrou prevádzkou (rozhoduje majiteľ)
- Doména `rozia.sk`: registrácia, pripojenie vo Verceli, `NEXT_PUBLIC_SITE_URL` a Site URL v Supabase na `https://rozia.sk`.
- Vercel **Pro** (Hobby je len na nekomerčné použitie).
- Ostrý Supabase projekt (Frankfurt, Pro so zálohami a PITR), migrácie 0001 až 0021, testy, pravidlá dokumentov, šablóny, prvý admin:
  postup krok za krokom v `docs/SUPABASE-PRODUKCIA.md` (bod 7).
- Údaje na webe v `lib/site.ts`: telefón, výška provízie, DIČ a IČ DPH; obchodné podmienky schválené advokátom (`approvedDocuments.terms`).
- Webhook z nacenime až po overení ostrej databázy (nacenime `docs/ULOHY-MAJITEL.md` bod 7).

## 7. Ostrý Supabase projekt
Celý postup je v `docs/SUPABASE-PRODUKCIA.md`. Stručne a v tomto poradí:
1. Nový projekt `rozia-prod` v organizácii najbyvanie, Frankfurt, plán Pro, heslo do správcu hesiel.
2. Migrácie jedným súborom: `node scripts/bundle-migrations.mjs --seed --bucket --out ../rozia-prod-0001-0021.sql`, celý obsah do SQL Editora → `MIGRÁCIE 0001–0021 OK`.
3. Testy `rls_crm.sql` až `rls_crm_19.sql` (každý `PRESLI`).
4. Šablóny: `seed-templates.mjs --upload --yes-production <ref>`, riadky šablón, `document_rules_default.sql`.
5. Auth: registrácia vypnutá, Site URL a Redirect URLs na produkčnú adresu, prvý admin cez `staff_template.sql` mimo repa.
6. SMTP Resend s vlastným kľúčom pre produkciu, šablóny e-mailov.
7. Vercel Production premenné na ostrý projekt, Preview na staging, Production Branch `main`, Redeploy.
8. Zálohy (denné, voliteľne PITR, skúška obnovy do nového projektu) a kontrolný zoznam po štarte (bod 10 návodu).
