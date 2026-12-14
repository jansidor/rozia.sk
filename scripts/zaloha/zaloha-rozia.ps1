<#
  Denný export zálohy Rozie (Supabase rozia-prod): databáza + súbory zo Storage.
  Kľúče sa čítajú len z premenných prostredia (nikdy z repa, nikdy do výstupu):
    ROZIA_DB_URL        pripojovací reťazec Postgres (Supabase -> Connect -> Session pooler)
    ROZIA_SUPABASE_URL  napr. https://jqrcttjkazgedzchshgg.supabase.co
    ROZIA_SERVICE_KEY   service_role kľúč (Supabase -> Settings -> API Keys)
  Voliteľné: ROZIA_BACKUP_DIR (predvolene C:\Agent\rozia.sk\zalohy), ROZIA_KEEP_DAYS (predvolene 30),
             ROZIA_PG_BIN (priečinok s pg_dump.exe, ak nie je v PATH).
  Skript len číta (pg_dump a GET/POST list/download); nič v produkcii nemení.
#>
param(
  [string]$OutDir = $(if ($env:ROZIA_BACKUP_DIR) { $env:ROZIA_BACKUP_DIR } else { 'C:\Agent\rozia.sk\zalohy' }),
  [int]$KeepDays = $(if ($env:ROZIA_KEEP_DAYS) { [int]$env:ROZIA_KEEP_DAYS } else { 30 }),
  [switch]$SkipStorage,
  [switch]$SkipDb
)
$ErrorActionPreference = 'Stop'

foreach ($n in 'ROZIA_SUPABASE_URL','ROZIA_SERVICE_KEY','ROZIA_DB_URL') {
  if (-not (Get-Item "env:$n" -ErrorAction SilentlyContinue)) {
    if (($n -eq 'ROZIA_DB_URL' -and $SkipDb) -or ($n -ne 'ROZIA_DB_URL' -and $SkipStorage)) { continue }
    throw "Chýba premenná prostredia $n"
  }
}

$stamp = Get-Date -Format 'yyyy-MM-dd'
$root  = Join-Path $OutDir $stamp
$tmp   = "$root.tmp"
if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
New-Item -ItemType Directory -Path $tmp | Out-Null
$log = Join-Path $tmp 'zaloha.log'
function Log($m) { $l = "$(Get-Date -Format 'HH:mm:ss') $m"; Write-Host $l; Add-Content -Path $log -Value $l -Encoding UTF8 }

try {
  # 1) Databáza (schéma aj dáta, schémy public a auth; storage obsahuje len metadáta, súbory ide zvlášť)
  if (-not $SkipDb) {
    $pg = 'pg_dump'
    if ($env:ROZIA_PG_BIN) { $pg = Join-Path $env:ROZIA_PG_BIN 'pg_dump.exe' }
    if (-not (Get-Command $pg -ErrorAction SilentlyContinue)) { throw 'pg_dump sa nenašiel. Nainštaluj PostgreSQL klientske nástroje alebo nastav ROZIA_PG_BIN.' }
    $dump = Join-Path $tmp 'databaza.dump'
    Log 'pg_dump: štart'
    & $pg --dbname="$env:ROZIA_DB_URL" --format=custom --no-owner --no-privileges --schema=public --schema=auth --file="$dump"
    if ($LASTEXITCODE -ne 0) { throw "pg_dump zlyhal (kód $LASTEXITCODE)" }
    if ((Get-Item $dump).Length -lt 10KB) { throw 'Výpis databázy je podozrivo malý' }
    Log ("pg_dump: hotovo, {0:N1} MB" -f ((Get-Item $dump).Length / 1MB))
  }

  # 2) Súbory zo Storage (všetky buckety)
  if (-not $SkipStorage) {
    $base = $env:ROZIA_SUPABASE_URL.TrimEnd('/')
    $h = @{ apikey = $env:ROZIA_SERVICE_KEY; Authorization = "Bearer $($env:ROZIA_SERVICE_KEY)" }
    $files = Join-Path $tmp 'subory'
    New-Item -ItemType Directory -Path $files | Out-Null
    $count = 0; $bytes = 0

    function Get-Objects($bucket, $prefix) {
      $offset = 0
      while ($true) {
        $body = @{ prefix = $prefix; limit = 100; offset = $offset; sortBy = @{ column = 'name'; order = 'asc' } } | ConvertTo-Json -Depth 4
        $items = Invoke-RestMethod -Method Post -Uri "$base/storage/v1/object/list/$bucket" -Headers $h -ContentType 'application/json' -Body $body
        if (-not $items -or $items.Count -eq 0) { break }
        foreach ($it in $items) {
          $path = if ($prefix) { "$prefix/$($it.name)" } else { $it.name }
          if ($null -eq $it.id) { Get-Objects $bucket $path } else { $path }
        }
        if ($items.Count -lt 100) { break }
        $offset += 100
      }
    }

    $buckets = Invoke-RestMethod -Uri "$base/storage/v1/bucket" -Headers $h
    foreach ($b in $buckets) {
      Log "Storage: bucket $($b.name)"
      foreach ($p in (Get-Objects $b.name '')) {
        $dest = Join-Path (Join-Path $files $b.name) ($p -replace '/', '\')
        New-Item -ItemType Directory -Force -Path (Split-Path $dest) | Out-Null
        $enc = ($p -split '/' | ForEach-Object { [uri]::EscapeDataString($_) }) -join '/'
        Invoke-WebRequest -Uri "$base/storage/v1/object/authenticated/$($b.name)/$enc" -Headers $h -OutFile $dest | Out-Null
        $count++; $bytes += (Get-Item $dest).Length
      }
    }
    Log ("Storage: {0} súborov, {1:N1} MB" -f $count, ($bytes / 1MB))
  }

  Log 'Záloha hotová'
  if (Test-Path $root) { Remove-Item $root -Recurse -Force }
  Move-Item $tmp $root
}
catch {
  Log "CHYBA: $($_.Exception.Message)"
  $failed = "$root.CHYBA"
  if (Test-Path $failed) { Remove-Item $failed -Recurse -Force }
  Move-Item $tmp $failed
  exit 1
}

# 3) Rotácia: zmaž dátumové priečinky staršie ako KeepDays (a staré neúspešné pokusy)
Get-ChildItem $OutDir -Directory | Where-Object { $_.Name -match '^\d{4}-\d{2}-\d{2}' -and $_.LastWriteTime -lt (Get-Date).AddDays(-$KeepDays) } |
  ForEach-Object { Remove-Item $_.FullName -Recurse -Force; Write-Host "Zmazané staré: $($_.Name)" }
