# Šifrovanie dokumentov v Rozii

Dokumenty nehnuteľností (zmluvy, LV, podklady) sa pri nahrávaní šifrujú v aplikácii (AES-256-GCM) a v úložisku Supabase leží len nečitateľný súbor. Pri stiahnutí ich aplikácia dešifruje po overení prístupu (maklér vlastného náboru, admin, právnik s žiadosťou).

## Ako to funguje
- Každý súbor má vlastný náhodný kľúč (DEK). DEK je zabalený hlavným kľúčom `ROZIA_FILE_KEY` a uložený v databáze (`mandate_files.enc_*`). Hlavný kľúč je len vo Verceli.
- Kľúč je viazaný na cestu súboru: súbor nejde vymeniť za iný.
- Bez nastaveného `ROZIA_FILE_KEY` sa nahráva ako doteraz (bez šifrovania). Staršie súbory ostávajú nezašifrované a otvárajú sa ako predtým.
- Ak je súbor zašifrovaný a kľúč chýba alebo je zlý, stiahnutie vráti jasnú chybu (503), nič sa nepoškodí.

## 1. Vygenerovanie kľúča (u vás, nie v chate)
```
node scripts/file-key.mjs generate
```
Vypíše kľúč `k1:...` a **odtlačok**. Kľúč uložte do správcu hesiel a offline kópiu (napr. USB v trezore). Odtlačok si zapíšte (nie je tajný).

## 2. Skúška zálohy kľúča (povinná pred nastavením)
```
node scripts/file-key.mjs verify
```
Vložte kľúč zo zálohy (nezobrazí sa). Odtlačok sa musí zhodovať s tým pri generovaní a skúška musí skončiť `OK`. Opakujte pre každú kópiu (správca hesiel aj offline).

## 3. Nastavenie vo Verceli
Project → Settings → Environment Variables: `ROZIA_FILE_KEY` = kľúč, Production, **Sensitive**. Potom nový deploy. Kľúč nedávajte do repa, chatu ani do `shared/.env` zálohy.

## 4. Strata kľúča
Bez kľúča sú zašifrované súbory nenávratne stratené. Preto dve zálohy kľúča (krok 1) a skúška (krok 2). Nočná záloha Rozie na MyJOB kľúč nesmie obsahovať.

## Rotácia kľúča
1. `node scripts/file-key.mjs generate k2`, zálohovať a overiť ako vyššie.
2. Vo Verceli: `ROZIA_FILE_KEY` = nový `k2:...`, `ROZIA_FILE_KEY_OLD` = starý `k1:...` (viac starých oddeľte čiarkou). Nové súbory idú pod k2, staré sa čítajú ďalej.
3. Voliteľne prebaliť staré súbory (dry-run predvolene): `node --env-file=.env.local scripts/file-key.mjs rewrap --apply --yes-production <ref>`. Až potom starý kľúč zo zálohy odstrániť (nie skôr).

## Obmedzenia
- Pri nahrávaní nad zapnutým šifrovaním leží nezašifrovaná dočasná kópia v `tmp/` pár sekúnd, server ju zmaže hneď po spracovaní; denná údržba maže pozostatky staršie ako 24 h.
- Kto má súčasne Vercel premenné aj servisný kľúč Supabase, súbory prečíta. Šifrovanie chráni pred únikom samotného úložiska alebo zálohy databázy.
- Už nahrané súbory sa nešifrujú spätne.
