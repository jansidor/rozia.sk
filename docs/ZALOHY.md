# Denná záloha produkcie (Windows)

Skript `scripts/zaloha/zaloha-rozia.ps1` exportuje databázu (`pg_dump`, schémy `public` a `auth`) a všetky súbory zo Supabase Storage
(doklady, zmluvy, šablóny) do priečinka s dátumom. Je len na čítanie, produkciu nemení. Kľúče nie sú v repe ani vo výstupe,
čítajú sa z premenných prostredia Windows.

## 1. Príprava (raz)
1. Nainštaluj PostgreSQL klientske nástroje (stačí „Command Line Tools“ z inštalátora PostgreSQL 17, verzia ≥ verzia Supabase DB). Ak `pg_dump` nie je v PATH, nastav `ROZIA_PG_BIN` (napr. `C:\Program Files\PostgreSQL\17\bin`).
2. Skript skopíruj do `C:\Agent\rozia.sk\zaloha-rozia.ps1`.
3. Nastav premenné používateľa (PowerShell, hodnoty vlož priamo, nikam ich nepíš do repa ani chatu):
   ```powershell
   setx ROZIA_DB_URL "postgresql://postgres.jqrcttjkazgedzchshgg:HESLO@aws-0-eu-central-1.pooler.supabase.com:5432/postgres"
   setx ROZIA_SUPABASE_URL "https://jqrcttjkazgedzchshgg.supabase.co"
   setx ROZIA_SERVICE_KEY "service_role kľúč"
   setx ROZIA_BACKUP_DIR "Z:\Rozia\zalohy"   # priečinok na MyJOB; bez toho C:\Agent\rozia.sk\zalohy
   ```
   `ROZIA_DB_URL`: Supabase → Connect → Session pooler (priame pripojenie na Free beží len cez IPv6). Presný hostiteľ je na tej obrazovke.
   Po `setx` otvor nové okno PowerShellu.
4. Ručná skúška: `powershell -ExecutionPolicy Bypass -File C:\Agent\rozia.sk\zaloha-rozia.ps1`. Vznikne `<ROZIA_BACKUP_DIR>\RRRR-MM-DD\` s `databaza.dump`, `subory\<bucket>\...` a `zaloha.log`. Pri chybe priečinok dostane príponu `.CHYBA` a skript skončí kódom 1.

## 2. Plánovač úloh (denne)
```powershell
schtasks /Create /TN "Rozia zaloha" /SC DAILY /ST 02:30 /RL LIMITED `
  /TR "powershell -NoProfile -ExecutionPolicy Bypass -File C:\Agent\rozia.sk\zaloha-rozia.ps1"
```
V Plánovači úloh ešte zaškrtni „Spustiť úlohu čo najskôr po zmeškanom spustení“ (PC môže byť v noci vypnutý). Premenné sa berú z účtu, pod ktorým úloha beží.
Rotácia: priečinky staršie ako 30 dní sa mažú (`ROZIA_KEEP_DAYS`). Skontroluj raz týždenne, že najnovší priečinok nemá príponu `.CHYBA`.

## 3. Obnova
- **Databáza** (do prázdneho projektu, nikdy rovno do produkcie bez rozhodnutia majiteľa): `pg_restore --no-owner --dbname "<URL cieľa>" databaza.dump`.
  Pri novom projekte najprv podľa `docs/SUPABASE-PRODUKCIA.md` a potom výpis; schéma `auth` obsahuje používateľov (účty tímu).
- **Súbory**: vytvor rovnaké buckety (migrácie ich zakladajú) a nahraj `subory\<bucket>\...` cez Storage API alebo `supabase storage cp -r`.
- Po obnove skontroluj prihlásenie, otvorenie dokladu a počet náborov.

## Poznámky
- Zálohu ukladaj mimo hostingu (MyJOB) a obmedz prístup: obsahuje osobné údaje klientov.
- `service_role` kľúč obchádza RLS: drž ho len v premenných tohto PC. Po úniku ho v Supabase vymeň.
