# Prevádzka: limity, obnovy a kontroly (stav 31. 12. 2026)

Zhrnutie auditu spoľahlivosti pre bezplatné plány Supabase a Vercelu. Hodnoty z prodovej databázy, len čítané.

## Kde admin vidí chyby
- **Hlásenia** (`/crm/hlasenia/`) a zvonček: pády stránok a akcií (`instrumentation.ts`), zlyhania Discord webhooku a od 31. 12. aj zlyhania dennej úlohy (cron) a chýbajúci `CRON_SECRET` (0080, `lib/crm/cron-log.ts`).
- Vercel Hobby drží runtime logy len 1 hodinu, preto bez záznamu v Hláseniach by zlyhanie crona nikto nevidel.
- Nezachytí: cron, ktorý sa vôbec nespustil (Vercel mimo prevádzky). Kontrola: raz týždenne Vercel → Settings → Cron Jobs → posledné spustenie.

## Limity bezplatných plánov a kedy na ne narazíme
| Zdroj | Limit | Stav 31. 12. | Kedy hrozí |
|---|---|---|---|
| Supabase databáza | 500 MB | 23 MB | nie v roku 2027 |
| Supabase Storage | 1 GB | 301 MB (fotky 276 MB, šablóny 25 MB, ~205 kB na fotku) | po nahraní dokladov náborov (bucket `crm-mandate-files` je zatiaľ prázdny): 60 náborov × 10 dokladov × 1–2 MB ≈ 0,6–1,2 GB; od 31. 12. sa JPG nad 1,5 MB pri nahraní zmenší na 2400 px (PDF, Word, PNG a staré súbory sa nemenia), teda v prvých mesiacoch po 1. 2. |
| Supabase egress | 5 GB/mes. | nezmerané | fotky inzerátov, ak sa servírujú priamo zo Supabase bez cache |
| Supabase pozastavenie | po 7 dňoch bez aktivity | denne prihlásení makléri | len ak by sa nepoužívalo týždeň (dovolenka); obnova v Dashboarde |
| Supabase zálohy | Free nemá denné zálohy ani PITR | vlastná záloha na MyJOB | každý deň bez zálohy = riziko straty dňa |
| Vercel nasadenia | 100/deň | 20+ za pár hodín pri viacerých vláknach | pri paralelnej práci viacerých vlákien; blokuje aj opravu produkcie |
| Vercel Hobby podmienky | podľa dokumentácie Vercelu určený na osobné, nekomerčné použitie ([plán Hobby](https://vercel.com/docs/plans/hobby), [Fair use](https://vercel.com/docs/limits/fair-use-guidelines); znenie som z cloudu neotvoril, over pred rozhodnutím) | firemná aplikácia | reálne riziko pozastavenia účtu podľa podmienok Vercelu; riešenie je Pro plán (platený), rozhodnutie majiteľa |

## Čo záloha nepokrýva a ako to obnoviť
Záloha (`scripts/zaloha/`, MyJOB) má databázu, metadáta storage a súbory. Ručne treba obnoviť:
- **Vercel premenné** (zoznam názvov v `docs/PROSTREDIA.md`): drž ich zálohované mimo Vercelu (správca hesiel), najmä `ROZIA_FILE_KEY`; bez neho sú šifrované dokumenty nečitateľné.
- **Supabase Auth nastavenia**: Site URL, Redirect URLs, vypnutá registrácia, SMTP (Resend), e-mailové šablóny z `docs/emaily/` a predmety.
- **Cron**: je vo `vercel.json`, obnoví sa nasadením.
- **DNS**: `rozia.najbyvanie.sk` (Vercel), Resend DKIM `resend._domainkey`, `send.rozia` (SPF + MX), DMARC.
- Obnova súborov do novej Supabase sa ešte neskúšala: najprv na stagingu podľa `OBNOVA-NAVOD.md`.

## E-mail (overené cez verejné DNS 31. 12.)
- DKIM `resend._domainkey.rozia.najbyvanie.sk`: je. SPF a MX pre `send.rozia.najbyvanie.sk` (Resend): sú.
- DMARC `_dmarc.rozia.najbyvanie.sk` = `p=none` bez `rua`: nič nehlási a nič nechráni. Hlavná doména `najbyvanie.sk` má `p=reject` (hlásenia ide na adresu hostingu, nie našu). Odporúčanie: `v=DMARC1; p=none; rua=mailto:<adresa určená Radovanom>`; adresa musí byť Radovanova alebo firemná (nie cudzia). Sprísniť na `quarantine` až podľa nazbieraných hlásení (aspoň 2 týždne bez nesúladov).

## Čo sa pravidelne obnovuje
- Google OAuth aplikácia v režime Testing: tokeny vypršia po 7 dňoch; pred maklérmi zverejniť aplikáciu.
- `CRON_SECRET`, `NACENIME_WEBHOOK_SECRET` (je aj `_PREVIOUS` na plynulú výmenu), VAPID kľúče (výmena odhlási push), Google client secret (po úniku v chate vymeniť), kľúče OpenAI a Anthropic (pri úniku).
- Vercel účet: 2FA do 20. 1. 2027.
- Supabase Auth: zapnúť „Leaked password protection“ (v Free nie je dostupná, je v Pro); preto aspoň minimálna dĺžka hesla 10.
