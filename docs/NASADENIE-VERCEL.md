# Nasadenie rozia.sk na Vercel (krok za krokom)

Postup na vykonanie hneď po prihlásení do Vercelu. Hodnoty kľúčov a tajomstiev zadáva človek sám priamo do polí, nikdy do chatu ani do repa.
Stav k 4. 12. 2026: Vercel projekt `rozia-sk` existuje (produkčná vetva `claude/eager-edison-tqydun`, adresa `https://rozia-sk.vercel.app`), Production premenné mieria zatiaľ na staging Supabase. Staging `rozia-staging` má migrácie 0001 až 0018 a seed `document_rules_default.sql`, prešli na ňom testy `rls_crm.sql` až `rls_crm_16.sql` (migrácie 0019 až 0021: pozri `docs/OSTRY-START.md` bod 1). Produkčný Supabase ešte neexistuje. Ďalší postup do ostrej prevádzky: `docs/OSTRY-START.md`.

## 0. Predpoklady
- Prístup do Vercelu (účet prihlásený cez GitHub `jansidor`).
- **Plán:** Vercel Hobby je podľa podmienok len na nekomerčné použitie. Pre web realitnej kancelárie treba **Pro** (alebo Hobby len na skúšku, kým nejde ostrá prevádzka).
- Kód: predvolená (produkčná) vetva repa je `claude/eager-edison-tqydun`; vetvy PR sa skúšajú ako Preview.

## 1. Projekt
1. Vercel → Add New → Project → Import `jansidor/rozia.sk` (ak repo nevidíš: Adjust GitHub App Permissions → povoliť repo).
2. Framework Preset: **Next.js** (zistí sám). Root Directory: `./`. Build a Install príkazy nechaj predvolené.
3. Node.js: **22.x** určuje `engines` v `package.json` (rovnako ako CI). Funkcie bežia vo Frankfurte (`regions: ["fra1"]` vo `vercel.json`), pri databáze Supabase eu-central-1.
4. Settings → Git → Production Branch: predvolená vetva repa **`claude/eager-edison-tqydun`** (alebo ju v GitHube premenuj na `main` a nastav `main`). Každý push do nej = produkčné nasadenie, ostatné vetvy a PR = Preview.
5. Prvý Deploy môže prebehnúť aj bez premenných: verejný web beží s prázdnymi dátami a CRM ukáže „Prihlásenie nie je nastavené“.

## 2. Premenné prostredia (Settings → Environment Variables)
| Premenná | Preview (staging) | Production | Poznámka |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | URL `rozia-staging` | URL ostrého projektu | Supabase → Project Settings → API |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | anon kľúč stagingu | anon kľúč ostrého | verejný kľúč |
| `SUPABASE_SERVICE_ROLE_KEY` | service_role stagingu | service_role ostrého | **tajný**, označ Sensitive; nikdy `NEXT_PUBLIC_` |
| `NEXT_PUBLIC_SITE_URL` | adresa preview (bod 4) | `https://rozia.sk` (dovtedy `https://<projekt>.vercel.app`) | bez lomky na konci |
| `NACENIME_WEBHOOK_SECRET` | vlastné (`openssl rand -hex 32`) | vlastné, iné ako Preview | Sensitive; rovnaké ako `NACENIME_LEAD_WEBHOOK_SECRET` v nacenime |
| `CRON_SECRET` | nemusí byť | `openssl rand -hex 32` | Sensitive; Vercel Cron beží len na Production |
| `OPENAI_API_KEY` | kľúč OpenAI (prepis reči) | kľúč OpenAI | **tajný**, Sensitive; bez neho hlasový záznam nefunguje (vložený text áno) |
| `ANTHROPIC_API_KEY` | kľúč Anthropic (vyplnenie listu) | kľúč Anthropic | **tajný**, Sensitive; voliteľne `ANTHROPIC_MODEL` (predvolene `claude-haiku-5-5`) a `OPENAI_TRANSCRIBE_MODEL` (predvolene `gpt-4o-transcribe`) |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | vlastné | vlastné | upozornenia do telefónu (0054). Pár vygeneruj `npx web-push generate-vapid-keys`; verejný kľúč bez Sensitive, súkromný **Sensitive**. Voliteľne `VAPID_SUBJECT` (`mailto:…`). Bez nich sa upozornenia nezapnú a CRM funguje ďalej |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | OAuth klient typu Web z Google Cloud | rovnaké | zápis do Google kalendára makléra (0070). Presmerovacia adresa v Google: `https://<adresa Rozie>/api/google/callback`, rozsah len `https://www.googleapis.com/auth/calendar.events`. Secret je **Sensitive**, nikdy do repa ani chatu. Funkcia sa v Môj účet ukáže, až keď sú nastavené obe a aj `ROZIA_FILE_KEY` (šifrovanie tokenu) |
| `ROZIA_DEMO_DATA` | `0` (alebo `1` na dizajnový náhľad) | `0` | v produkcii sa ukážkové dáta aj tak nenačítajú |

**Kým neexistuje ostrý Supabase, Production premenné Supabase nenastavuj.** Produkcia potom beží ako verejný web bez CRM, čo je bezpečné.
Po zmene premenných treba nové nasadenie (Deployments → … → Redeploy).

## 3. Doména
1. Najprv zisti, či je `rozia.sk` zaregistrovaná (k 2. 12. 2026 sa v DNS neprekladá). Ak nie, zaregistruj ju.
2. Vercel → Settings → Domains → Add `rozia.sk` a `www.rozia.sk` (presmerovanie www → rozia.sk).
3. U správcu DNS nastav záznamy, ktoré Vercel ukáže (zvyčajne A pre `rozia.sk` a CNAME pre `www`). Počkaj na „Valid Configuration“ a HTTPS certifikát.
4. Potom zmeň `NEXT_PUBLIC_SITE_URL` (Production) na `https://rozia.sk`, Site URL v Supabase a Redeploy.

## 4. Staging v prehliadači (Preview)
1. Otvor PR v GitHube; Vercel pridá odkaz na Preview. Stabilná adresa vetvy má tvar `https://rozia-sk-git-<vetva>-<tím>.vercel.app`.
2. Preview je chránený prihlásením do Vercelu (Deployment Protection). Na skúšku tebou to stačí. Pozvaný kolega by sa cez odkaz z e-mailu nedostal,
   preto pozvánky ľuďom mimo Vercelu skúšaj až na produkcii alebo na doméne pridelenej vetve `staging` (Domains → Add → Git Branch).
3. Supabase `rozia-staging` → Authentication → URL Configuration:
   - Site URL = adresa preview (bez lomky na konci),
   - Redirect URLs: pridaj `https://*-<tím>.vercel.app/**` (náhľady) a neskôr `https://rozia.sk/**`.

## 5. E-maily (pozvánka, nové heslo)
Podľa `docs/PROSTREDIA.md` bod 8: SMTP (Resend), potom šablóny `docs/emaily/pozvanka.html` a `docs/emaily/nove-heslo.html`.
Resend potrebuje doménu s DNS. Kým `rozia.sk` neexistuje, dá sa dočasne použiť iná tvoja doména (napr. `nacenime.sk`) s odosielateľom „Rozia CRM“.

## 6. Kontrola po nasadení (staging, potom produkcia)
- [ ] Verejný web sa načíta, `/crm/` presmeruje na prihlásenie.
- [ ] Prihlásenie QA adminom: menu Tím a Nastavenia; prepnutie Fáza 1 ↔ Fáza 2 sa uloží a objaví v audite.
- [ ] Tím: úprava kolegu (rola, pobočka, dostupnosť); admin si nevie vypnúť vlastný účet.
- [ ] Môj účet: maklér nastaví Neprítomný do dátumu a späť; zmena hesla.
- [ ] Zabudnuté heslo a pozvánka (po SMTP): e-mail príde, odkaz → „Pokračovať“ → nastavenie hesla → CRM.
- [ ] Testovací lead: `node scripts/send-test-lead.mjs https://<adresa>/api/inbound/nacenime/` → `HTTP 200` (pozri `docs/PROSTREDIA.md` bod 6), potom testovacie údaje zmaž.
- [ ] Production: Vercel → Cron Jobs, úloha `/api/cron/retention/` po prvom behu bez chyby.

## 7. Ostrá produkcia (až po rozhodnutí majiteľa)
1. Nový Supabase projekt (Frankfurt), plán **Pro** (denné zálohy, PITR); over obnovenie zálohy.
2. Auth: verejná registrácia vypnutá, SMTP a šablóny ako na stagingu, Site URL `https://rozia.sk`.
3. SQL Editor: migrácie `0001` až `0021` v poradí, `supabase/seed/branches.sql`, testy `rls_crm*.sql`, potom (po schválení pravidiel) `document_rules_default.sql`. Seed `staging_staff.sql` **nie**.
4. Vercel Production premenné z ostrého projektu, Redeploy.
5. Prvý admin ručne (Authentication → Users + `supabase/seed/staff_template.sql` mimo repa), ďalší cez CRM → Tím → Pozvať.
6. Až potom webhook z nacenime (nacenime `docs/ULOHY-MAJITEL.md` bod 7).

## Návrat späť
- Zlé nasadenie: Vercel → Deployments → predchádzajúce → **Promote to Production** (okamžite).
- Migrácie 0009 a 0010 len nahrádzajú funkcie a politiky; nič nemažú v údajoch.
