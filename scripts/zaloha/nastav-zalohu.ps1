<#
  Jednorazové nastavenie zálohy Rozie na MyJOB. Spusti: PowerShell -> cd C:\Agent\rozia.sk -> .\nastav-zalohu.ps1
  Opýta sa na 2 hodnoty skrytým vstupom (nič sa nezobrazí ani nezapíše do histórie ani do logu),
  overí ich na živom prode (len čítanie), uloží do používateľských premenných Windows
  a zaregistruje kontrolu, ktorá ťa upozorní, ak záloha prestane vznikať.
#>
$ErrorActionPreference = 'Stop'
$ref  = 'jqrcttjkazgedzchshgg'
$base = "https://$ref.supabase.co"

function Read-Secret($prompt) {
  $s = Read-Host $prompt -AsSecureString
  $b = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)
  try { ([Runtime.InteropServices.Marshal]::PtrToStringBSTR($b)).Trim() } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b) }
}

# psql / pg_dump
$pgBin = $env:ROZIA_PG_BIN
if (-not $pgBin) { $pgBin = [Environment]::GetEnvironmentVariable('ROZIA_PG_BIN', 'User') }
if (-not $pgBin -and -not (Get-Command psql -ErrorAction SilentlyContinue)) {
  $c = Get-ChildItem 'C:\Program Files\PostgreSQL' -Directory -ErrorAction SilentlyContinue | Sort-Object Name -Descending |
       Where-Object { Test-Path (Join-Path $_.FullName 'bin\psql.exe') } | Select-Object -First 1
  if ($c) { $pgBin = Join-Path $c.FullName 'bin' }
}
$psql = if ($pgBin) { Join-Path $pgBin 'psql.exe' } else { 'psql' }
if (-not (Get-Command $psql -ErrorAction SilentlyContinue)) { throw 'psql sa nenašiel. Nainštaluj PostgreSQL klientske nástroje.' }

Write-Host ''
Write-Host '1/2  Databáza: Supabase -> projekt rozia-prod -> Connect -> Session pooler -> Connection string.'
Write-Host '     Vlož celý reťazec postgresql://... s TVOJÍM heslom namiesto [YOUR-PASSWORD].'
$db = Read-Secret 'ROZIA_DB_URL'
if ($db -notmatch '^postgres(ql)?://') { throw 'Reťazec musí začínať postgresql://' }
if ($db -match '\[YOUR-PASSWORD\]|\[PASSWORD\]') { throw 'V reťazci ostalo [YOUR-PASSWORD]. Nahraď ho heslom.' }
if ($db -notmatch $ref) { throw 'Reťazec nepatrí do rozia-prod (chýba ref projektu). Skontroluj, že si v správnom projekte.' }

Write-Host ''
Write-Host '2/2  Kľúč: Supabase -> rozia-prod -> Project Settings -> API Keys -> "secret" kľúč (sb_secret_...),'
Write-Host '     alebo na záložke Legacy API Keys "service_role" (eyJ...). Nikdy nie publishable/anon.'
$key = Read-Secret 'ROZIA_SERVICE_KEY'
if ($key -notmatch '^(sb_secret_|eyJ)') { throw 'Kľúč musí byť secret (sb_secret_...) alebo service_role (eyJ...).' }

Write-Host ''
Write-Host 'Overujem pripojenie (len čítanie)...'
$env:PGCONNECT_TIMEOUT = '15'
$ErrorActionPreference = 'Continue'
$out = & $psql --dbname="$db" -t -A -c 'select count(*) from public.staff' 2>&1
$code = $LASTEXITCODE
$ErrorActionPreference = 'Stop'
if ($code -ne 0) { throw 'Pripojenie k databáze zlyhalo. Skontroluj heslo a že ide o Session pooler. Nič sa neuložilo.' }
Write-Host ("  Databáza OK (public.staff: {0} riadkov)" -f (($out | Select-Object -First 1).ToString().Trim()))

$h = @{ apikey = $key }
if ($key -like 'eyJ*') { $h.Authorization = "Bearer $key" }
try { $b = Invoke-RestMethod -Uri "$base/storage/v1/bucket" -Headers $h }
catch { throw 'Kľúč Storage neprijal. Skús druhý typ kľúča (secret <-> legacy service_role). Nič sa neuložilo.' }
Write-Host ("  Storage OK (bucketov: {0})" -f @($b).Count)

[Environment]::SetEnvironmentVariable('ROZIA_DB_URL', $db, 'User')
[Environment]::SetEnvironmentVariable('ROZIA_SERVICE_KEY', $key, 'User')
[Environment]::SetEnvironmentVariable('ROZIA_SUPABASE_URL', $base, 'User')
if ($pgBin) { [Environment]::SetEnvironmentVariable('ROZIA_PG_BIN', $pgBin, 'User') }
$db = $null; $key = $null; $env:ROZIA_DB_URL = $null
Write-Host '  Uložené do používateľských premenných.'

# kontrola, že záloha vzniká (9:00 a pri prihlásení)
try {
  $act = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "C:\Agent\rozia.sk\kontrola-zalohy.ps1"'
  $trg = @((New-ScheduledTaskTrigger -Daily -At 9:00), (New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME))
  Register-ScheduledTask -TaskName 'Rozia kontrola zalohy' -Action $act -Trigger $trg -Force | Out-Null
  Write-Host '  Kontrola zálohy zaregistrovaná (9:00 a pri prihlásení).'
} catch { Write-Host '  Kontrolu zálohy sa nepodarilo zaregistrovať (spusti ju ručne podľa návodu).' }

Write-Host ''
$a = Read-Host 'Spustiť zálohu hneď teraz? (A/N)'
if ($a -match '^[AaYy]') { & 'C:\Agent\rozia.sk\zaloha-rozia.ps1' }
Write-Host 'Hotovo.'
