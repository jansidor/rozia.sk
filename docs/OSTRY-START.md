# Ostrý štart rozia.sk (kontrolný zoznam)

Stav k 14. 12. 2026. Kroky, ktoré menia produkciu, DNS alebo posielajú e-maily, robí alebo schvaľuje majiteľ. Hodnoty kľúčov a tajomstiev
sa nikdy nepíšu do repa, PR ani chatu: zadávajú sa priamo do Vercelu, Supabase alebo `shared/.env` na serveri nacenime.

## 1. Hotové
- **Vercel** projekt `rozia-sk`: Production Branch `main`, funkcie vo Frankfurte (`fra1`), cron retencie (`17 3 * * *`).
  Pripojené domény: `rozia.najbyvanie.sk` (používa sa), `rozia.sk`, `www` verzie a `rozia-sk.vercel.app`.
- **Supabase `rozia-prod`** (Frankfurt, ref `jqrcttjkazgedzchshgg`): migrácie 0001 až 0031, šablóny dokumentov, účty tímu (admin, financie, právnik, makléri).
  Migrácie sa spúšťajú cez SQL Editor, preto ich zoznam v Supabase (`list_migrations`) je prázdny. Staging `rozia-staging` slúži na skúšky.
- **E-maily**: SMTP cez Resend, slovenské šablóny (`docs/emaily/`), jediná adresa `rozia.najbyvanie.sk` (`NEXT_PUBLIC_SITE_URL`, Site URL a Redirect URLs v Supabase).
- **Právne a AI**: DPA s OpenAI a Anthropic odsúhlasené, zásady aktualizované, `approvedDocuments` (zásady, podmienky) sú `true`. Hlas: prepis OpenAI, vyplnenie Claude (`ANTHROPIC_WORKSPACE_ID` nastavené).
- **Dáta**: nábory vyčistené, zmluvy z LV (PR 57), import klientov z crm2.

## 2. Otvorené: musí urobiť majiteľ
1. **Doména `rozia.sk`**: vo Verceli pripojená, ale DNS u registrátora na Vercel nesmeruje (Vercel hlási `misconfigured`).
   U správcu DNS nastav záznamy, ktoré ukazuje Vercel → Domains → `rozia.sk` (A `76.76.21.21` alebo CNAME `cname.vercel-dns.com`).
   Potom `NEXT_PUBLIC_SITE_URL` vo Verceli, Site URL a Redirect URLs v Supabase prepnúť na `https://rozia.sk`, Redeploy bez cache, skúška „Zabudnuté heslo“.
   Do prepnutia platí `rozia.najbyvanie.sk`.
2. **Zálohy**: Supabase Free ich nemá (ani PITR) a po nečinnosti sa pozastaví. Rozhodnutie z 14. 12.: zatiaľ Free a ručné zálohy
   (`rozia/zalohy/` v projektových súboroch). Denný export (databáza + súbory zo Storage, rotácia 30 dní, Plánovač úloh)
   je pripravený v `docs/ZALOHY.md`; zapnúť ho má majiteľ na svojom PC. Na ostrú prevádzku s klientskými údajmi odporúčame Pro.
3. **Vercel Hobby** je len na nekomerčné použitie, na ostro treba Pro (okrem toho Skew Protection proti chybe po novom nasadení).
4. **E-faktúry** (povinnosť od 1. 1. 2027): Financie → Faktúry → Vystavovateľ: DIČ, IČ DPH, dátum platiteľa DPH.
5. **Údaje na webe v `lib/site.ts`**: telefón, výška provízie, DIČ, IČ DPH (zatiaľ `null`).
6. **Hlas**: dokončiť skúšku vyplnenia pracovného listu (sekcia „Hlasový záznam náboru“ v pracovnom liste).
7. **nacenime**: FTP súbory `overit-napojenie.txt` a `fronta.txt`, zálohy mimo hostingu, webhook do Rozie zapnúť až po overení
   (nacenime `docs/ULOHY-MAJITEL.md` bod 7).
8. **Výmena tajomstiev** (ak sa niekedy objavili v chate): `CRON_SECRET` a `NACENIME_WEBHOOK_SECRET` podľa postupu nižšie.
9. **Supabase Auth**: ochrana proti uniknutým heslám (leaked password protection) je dostupná až na Pro.

## 3. Výmena tajomstiev
**CRON_SECRET**: Vercel → Settings → Environment Variables → Edit, nová hodnota (64 znakov, Sensitive, Production), Redeploy.
Ráno po 3:17 UTC skontroluj Cron Jobs: posledný beh 200.

**NACENIME_WEBHOOK_SECRET** (bez výpadku):
1. Vercel: pridaj `NACENIME_WEBHOOK_SECRET_PREVIOUS` = súčasná hodnota (z nacenime `shared/.env`, `NACENIME_LEAD_WEBHOOK_SECRET`).
2. Vercel: `NACENIME_WEBHOOK_SECRET` = nová hodnota (min. 32 znakov), Redeploy.
3. Server nacenime: v `shared/.env` nastav `NACENIME_LEAD_WEBHOOK_SECRET` na tú istú novú hodnotu.
4. Skúška: `NACENIME_WEBHOOK_SECRET=<nová> node scripts/send-test-lead.mjs https://rozia.najbyvanie.sk/api/inbound/nacenime/` → `HTTP 200`, testovacie údaje zmazať (`docs/PROSTREDIA.md` bod 6).
5. Zmaž `NACENIME_WEBHOOK_SECRET_PREVIOUS` a Redeploy.

## 4. Pravidelná kontrola po štarte
- Vercel → Deployments: produkčné nasadenie z `main` je READY, Cron Jobs beží.
- Supabase → Advisors: bezpečnostné hlásenia bez nových položiek (zostávajú len zámerné: RLS bez politík pre fronty, funkcie pre prihlásených).
- Záloha (kým je Free): denný export podľa `docs/ZALOHY.md`; skontroluj, že najnovší priečinok nemá príponu `.CHYBA`.
- Postup nasadenia a návratu: `docs/NASADENIE-VERCEL.md`, nový ostrý projekt od nuly: `docs/SUPABASE-PRODUKCIA.md`.
