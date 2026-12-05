# Účty tímu z CSV (hromadne)

Skript `scripts/create-staff.mjs` vytvorí účty maklérov, adminov a Financií zo zoznamu. Zoznam s menami a e-mailami do repa nepatrí (repo je verejné), drží sa mimo neho. Vzor: `scripts/staff-example.csv`.

```
meno,email,pobocka,rola
Ján Vzorový,jan.vzorovy@example.sk,Ružomberok,admin
Eva Skúšobná,eva.skusobna@example.sk,Martin,maklér
Fiktívna Finančníčka,,,financie
```

- Rola: `maklér`, `admin`, `financie`. Maklér musí mať pobočku (názov ako v CRM). Riadok bez e-mailu sa preskočí.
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
