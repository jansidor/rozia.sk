# Účty tímu z CSV (hromadne)

Skript `scripts/create-staff.mjs` vytvorí účty maklérov, adminov a Financií zo zoznamu. Zoznam s menami a e-mailami do repa nepatrí (repo je verejné), drží sa mimo neho. Vzor: `scripts/staff-example.csv`.

```
meno,email,pobocka,rola
Ján Vzorový,jan.vzorovy@example.sk,Ružomberok,admin
Eva Skúšobná,eva.skusobna@example.sk,Martin,maklér
Fiktívna Finančníčka,,,financie
Fiktívny Právnik,pravnik@example.sk,,právnik
```

- Rola: `maklér`, `admin`, `financie`, `právnik` (právnik nemá pobočku a vidí len žiadosti o zmluvy, ktoré mu maklér odoslal). Maklér musí mať pobočku (názov ako v CRM). Riadok bez e-mailu sa preskočí.
- Predvolene **dry-run**. So servisným kľúčom v prostredí len číta a vypíše plán: `create`, `add-staff`, `ok`, `differs`, `error`.
- Idempotentný: existujúci účet a zamestnanca nemení, rozdiel v role či pobočke len nahlási (zmena v CRM → Tím).
- E-maily sa neposielajú (staging nemá SMTP). Nový účet nemá heslo; skript vygeneruje jednorazový odkaz na nastavenie hesla a zapíše ho len do súboru `--links-out` (mimo repa, práva 600). Do konzoly nejde nič citlivé.
- Odkaz platí podľa Supabase Auth → Email OTP Expiration. Nový odkaz: `--relink`.

```
# kontrola súboru (bez databázy) alebo plán (so servisným kľúčom v prostredí, len číta)
node scripts/create-staff.mjs ..\ucty-timu.csv
# zápis na staging
node scripts/create-staff.mjs ..\ucty-timu.csv --apply --yes-staging --links-out ..\odkazy-heslo.csv
```

Premenné: `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (z `.env.local`, nikdy do repa) a `NEXT_PUBLIC_SITE_URL` (adresa CRM v odkazoch, predvolene `https://rozia-sk.vercel.app`).

## Financovanie cez nás (migrácia 0019)

Maklér na detaile náboru stlačí „Chce financovanie cez nás“. Rola Financie vidí v zozname Financovanie všetky nábory a označené zvýraznené zelenou, s filtrom „Chcú financovanie cez nás“ a dlaždicou na Prehľade. Príznak mení len maklér na svojom aktívnom nábore alebo admin; každá zmena je v audite.

## Dokumentácia a právnik (migrácia 0029)

- Maklér nahrá k náboru dokumenty a podklady (PDF, Word .docx, JPG, PNG, do 4 MB, najviac 60 súborov) do sekcie Dokumentácia a odošle nábor právnikovi s druhom zmluvy a pokynmi.
- Právnik (rola `právnik`) vidí len žiadosti, ktoré mu maklér odoslal: údaje potrebné na zmluvu (adresa, parcela, LV, cena, meno klienta a makléra) a dokumentáciu náboru. Nevidí provízie, faktúry, financovanie, ocenenia, klientov ani iné nábory (databáza to vynucuje, test `supabase/tests/rls_crm_26.sql`).
- Priebeh: odoslané → prevzaté → vypracované, alebo vrátené makléra s dôvodom (maklér doplní a odošle znova). Právnik nahrá návrh zmluvy, maklér ho vidí v tej istej sekcii.
- Súbory sú v súkromnom bucket-e `crm-mandate-files` (bez politík; nahráva a podpisuje ich server). Nahratie, stiahnutie a zmazanie je v audite. Pri uzavretí náboru ako nedohodnutého a pri anonymizácii sa súbory zmažú (fronta sa vyprázdni dennou údržbou `/api/cron/retention`).
- Bucket na Supabase: `node scripts/bundle-migrations.mjs --od 0029 --do 0029 --bucket` ho pridá, alebo ho vytvor ručne (Storage → New bucket, **Private**, limit 4 MB).

## Hlasový záznam náboru

Na pracovnom liste maklér nahrá hlas (alebo súbor, alebo vloží text). Server záznam prepíše (OpenAI, slovenčina), z prepisu vymaže rodné čísla a Claude navrhne vyplnenie polí. Návrh sa len vloží do formulára, uloží ho až maklér po kontrole. Nahrávka sa neukladá. Pred nahrávaním musí maklér potvrdiť, že klient so záznamom súhlasil. Hlas je aj pri novom nábore (Nový nábor → Z hlasu): návrh typu, klienta, adresy a katastra sa vloží do formulára a nábor sa založí až po kontrole (migrácia 0030 pridáva limit aj pre nový nábor). Limit: 30 použití na používateľa za 24 hodín. Potrebné sú premenné `OPENAI_API_KEY` a `ANTHROPIC_API_KEY` (viď NASADENIE-VERCEL.md); externé služby spracúvajú osobné údaje, treba mať odsúhlasené ich podmienky o spracovaní (DPA) a doplniť ich do zásad ochrany osobných údajov.

## Inzeráty a portály (migrácia 0042)

- Inzerát vznikne z náboru (Vytvoriť inzerát) alebo načítaním ponuky z realitynb.sk (admin, Inzeráty → Načítať ponuku; dá sa zopakovať, existujúce neprepíše). Načítané inzeráty nemajú makléra, priradí ho admin.
- Tabuľky `crm_listings*` sú oddelené od `listings` verejného webu, nič z nich sa na webe samo nezobrazí. Aktívne inzeráty vidia všetci makléri, mení ich len maklér inzerátu a admin (test `supabase/tests/rls_crm_31.sql`).
- Denná kontrola (migrácia 0043, `/api/cron/offer/`, Vercel Cron 4:20 UTC, `CRON_SECRET`): nové ponuky z realitynb.sk načíta aj s fotkami a upozorní adminov, zmenu ceny alebo stavu len označí a upozorní makléra (bez makléra adminov). Ak web ukáže menej než polovicu známej ponuky, zmiznuté ponuky sa neoznačia. Test `supabase/tests/rls_crm_32.sql`. Migráciu 0043 spustiť pred zlúčením kódu.
- Portály: maklér potvrdí zverejnenie, stiahne balík (text a fotky), vloží ho na portál a zapíše odkaz a počet zobrazení. Automatický export: Nehnutelnosti.sk je pripravený a vypnutý (nižšie), Bazoš čaká na prístup.
- Nehnutelnosti.sk (migrácia 0090), podľa [dokumentácie importu](https://plt.unitedclassifieds.sk/import/docs/v1/realsoft/docs/import/intro): portál si celú ponuku sťahuje ako jeden súbor JSON (raz za 12 hodín). Rozia ho vystavuje na `/api/export/nehnutelnosti/<kľúč>/`, fotky na podpísaných adresách `/api/export/foto/…`.
  - **Zapnutie:** v dohode s portálom, potom vo Verceli (Production) nastaviť `NEHNUTELNOSTI_FEED_KEY` (`openssl rand -hex 32`), nasadiť a portálu poslať adresu. Bez premennej adresa neexistuje (404). Vypnutie: premennú zmazať a nasadiť.
  - V súbore sú len inzeráty v stave Aktívny alebo Rezervovaný, ktorých zverejnenie maklér potvrdil a ktoré majú všetky povinné údaje. Ručne vložené na portál sa vynechajú, aby neboli dvakrát. Pri chybe databázy vráti 503, nie prázdnu ponuku.
  - Predvyplnenie (`lib/crm/nehnutelnosti-suggest.ts`, bez AI): návrh z údajov inzerátu, pracovného listu, LV, náboru a textu, pri každom poli so zdrojom. Neukladá sa sám, uloží ho až maklér. Keď si zdroje odporujú alebo text hovorí „možnosť“, „bez“ a podobne, pole ostane prázdne. Plocha, poschodie, stav a energetická trieda, ktoré inzerátu chýbajú, sa vypĺňajú tu a uložia sa do inzerátu.
  - Povinné polia a číselníky: `lib/crm/nehnutelnosti.ts`. Lokality: `node scripts/nehnutelnosti-locations.mjs`. Testy: `tests/nehnutelnosti.test.ts` (aj proti schéme portálu), `supabase/tests/rls_crm_67.sql`.
  - Validátor portálu `POST https://plt.unitedclassifieds.sk/import/api/v1/realsoft/validation` nekontroluje podmienené povinné polia ani číselníky lokalít. Skúšať len s vymyslenými údajmi.
- Fotky sú v súkromnom buckete `crm-listing-photos`, zmenšené v prehliadači na 1920 px (bez EXIF) s náhľadom 480 px. Zmazané fotky odstráni denná údržba `/api/cron/retention`.
- Nasadenie, pred zlúčením kódu: `node scripts/bundle-migrations.mjs --od 0042 --do 0042 --bucket` vypíše migráciu aj s bucketom.
