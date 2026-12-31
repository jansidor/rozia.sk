<#
  Denný export zálohy Rozie (Supabase rozia-prod): databáza (vrátane GRANTov), metadáta Storage,
  zoznam rozšírení a všetky súbory zo Storage (všetky buckety, aj nové).
  Hodnoty sa čítajú z premenných prostredia (procesu, a ak chýbajú, z používateľských premenných Windows).
  Nikdy sa nevypisujú ani nelogujú:
    ROZIA_DB_URL        pripojovací reťazec Postgres (Session pooler)
    ROZIA_SUPABASE_URL  napr. https://jqrcttjkazgedzchshgg.supabase.co
    ROZIA_SERVICE_KEY   service_role / secret kľúč
  Voliteľné: ROZIA_BACKUP_DIR (predvolene C:\Agent\rozia.sk\zalohy), ROZIA_KEEP_DAYS (30), ROZIA_PG_BIN.
  Skript len číta; nič v produkcii nemení.
  Pri zlyhaní: priečinok <dátum>.CHYBA so zaloha.log, súbor ROZIA-ZALOHA-ZLYHALA.txt na Ploche
  a oznámenie vo Windows. Po úspechu sa súbor na Ploche zmaže.
#>
param(
  [string]$OutDir = $(if ($env:ROZIA_BACKUP_DIR) { $env:ROZIA_BACKUP_DIR } else { 'C:\Agent\rozia.sk\zalohy' }),
  [int]$KeepDays = $(if ($env:ROZIA_KEEP_DAYS) { [int]$env:ROZIA_KEEP_DAYS } else { 30 }),
  [switch]$SkipStorage,
  [switch]$SkipDb
)
$ErrorActionPreference = 'Stop'

foreach ($n in 'ROZIA_DB_URL','ROZIA_SUPABASE_URL','ROZIA_SERVICE_KEY','ROZIA_PG_BIN') {
  if (-not (Get-Item "env:$n" -ErrorAction SilentlyContinue)) {
    $v = [Environment]::GetEnvironmentVariable($n, 'User')
    if ($v) { Set-Item "env:$n" $v }
  }
}

$marker = Join-Path ([Environment]::GetFolderPath('Desktop')) 'ROZIA-ZALOHA-ZLYHALA.txt'

function Notify($title, $text) {
  try {
    $title = [Security.SecurityElement]::Escape($title); $text = [Security.SecurityElement]::Escape($text)
    [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
    [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null
    $xml = New-Object Windows.Data.Xml.Dom.XmlDocument
    $xml.LoadXml("<toast scenario='reminder'><visual><binding template='ToastGeneric'><text>$title</text><text>$text</text></binding></visual></toast>")
    $app = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe'
    [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($app).Show([Windows.UI.Notifications.ToastNotification]::new($xml))
  } catch { }
}

$stamp = Get-Date -Format 'yyyy-MM-dd'
$root  = Join-Path $OutDir $stamp
$tmp   = "$root.tmp"
if (-not (Test-Path $OutDir)) { New-Item -ItemType Directory -Path $OutDir | Out-Null }
if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
New-Item -ItemType Directory -Path $tmp | Out-Null
$log = Join-Path $tmp 'zaloha.log'
function Run-Pg($exe, [string[]]$arguments, $what) {
  $prev = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
  $o = & $exe @arguments 2>&1 | Out-String
  $code = $LASTEXITCODE
  $ErrorActionPreference = $prev
  if ($code -ne 0) {
    $line = (($o -split "`n" | Where-Object { $_.Trim() } | Select-Object -First 1) -as [string])
    if ($line) { $line = ($line -replace 'postgres(ql)?://\S+', '<url>').Trim() }
    throw "$what zlyhal (kód $code): $line"
  }
}
function Log($m) { $l = "$(Get-Date -Format 'HH:mm:ss') $m"; Write-Host $l; Add-Content -Path $log -Value $l -Encoding UTF8 }

try {
  foreach ($n in 'ROZIA_SUPABASE_URL','ROZIA_SERVICE_KEY','ROZIA_DB_URL') {
    if (-not (Get-Item "env:$n" -ErrorAction SilentlyContinue)) {
      if (($n -eq 'ROZIA_DB_URL' -and $SkipDb) -or ($n -ne 'ROZIA_DB_URL' -and $SkipStorage)) { continue }
      throw "Chýba premenná prostredia $n (spusti nastav-zalohu.ps1)"
    }
  }

  # 1) Databáza (schémy public a auth)
  if (-not $SkipDb) {
    $pg = 'pg_dump'
    if ($env:ROZIA_PG_BIN) { $pg = Join-Path $env:ROZIA_PG_BIN 'pg_dump.exe' }
    if (-not (Get-Command $pg -ErrorAction SilentlyContinue)) { throw 'pg_dump sa nenašiel. Nainštaluj PostgreSQL klientske nástroje alebo nastav ROZIA_PG_BIN.' }
    $dump = Join-Path $tmp 'databaza.dump'
    Log 'pg_dump: štart'
    # bez --no-privileges: v zálohe sú aj GRANTy (anon/authenticated/service_role), obnova nepotrebuje ručné dopĺňanie
    Run-Pg $pg @("--dbname=$($env:ROZIA_DB_URL)", '--format=custom', '--no-owner', '--schema=public', '--schema=auth', "--file=$dump") 'pg_dump'
    if ((Get-Item $dump).Length -lt 10KB) { throw 'Výpis databázy je podozrivo malý' }
    Log ("pg_dump: hotovo, {0:N1} MB" -f ((Get-Item $dump).Length / 1MB))

    # metadáta Storage (buckety, objekty, politiky nad storage.objects)
    $sdump = Join-Path $tmp 'storage-metadata.dump'
    Run-Pg $pg @("--dbname=$($env:ROZIA_DB_URL)", '--format=custom', '--no-owner', '--schema=storage', "--file=$sdump") 'pg_dump storage'
    Log ("pg_dump storage: hotovo, {0:N1} MB" -f ((Get-Item $sdump).Length / 1MB))

    # zoznam rozšírení a verzia servera (na obnovu do nového projektu)
    $psql = if ($env:ROZIA_PG_BIN) { Join-Path $env:ROZIA_PG_BIN 'psql.exe' } else { 'psql' }
    $ext = & $psql --dbname="$env:ROZIA_DB_URL" -t -A -c "select extname || ' ' || extversion from pg_extension order by 1" 2>$null
    if ($LASTEXITCODE -eq 0) { Set-Content -Path (Join-Path $tmp 'rozsirenia.txt') -Value $ext -Encoding UTF8; Log 'rozsirenia.txt: hotovo' }
    $dbObjects = & $psql --dbname="$env:ROZIA_DB_URL" -t -A -c "select count(*) from storage.objects" 2>$null
    if ($LASTEXITCODE -ne 0) { $dbObjects = $null }
  }

  # 2) Súbory zo Storage (všetky buckety)
  if (-not $SkipStorage) {
    $base = $env:ROZIA_SUPABASE_URL.TrimEnd('/')
    $h = @{ apikey = $env:ROZIA_SERVICE_KEY }
    if ($env:ROZIA_SERVICE_KEY -like 'eyJ*') { $h.Authorization = "Bearer $($env:ROZIA_SERVICE_KEY)" }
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

    $buckets = Invoke-RestMethod -Uri "$base/storage/v1/bucket?limit=1000" -Headers $h
    $manifest = New-Object System.Collections.Generic.List[string]
    $manifest.Add('bucket;cesta;bajty;sha256')
    foreach ($b in $buckets) {
      Log "Storage: bucket $($b.name)"
      $bc = 0
      foreach ($p in (Get-Objects $b.name '')) {
        $dest = Join-Path (Join-Path $files $b.name) ($p -replace '/', '\')
        New-Item -ItemType Directory -Force -Path (Split-Path $dest) | Out-Null
        $enc = ($p -split '/' | ForEach-Object { [uri]::EscapeDataString($_) }) -join '/'
        Invoke-WebRequest -Uri "$base/storage/v1/object/authenticated/$($b.name)/$enc" -Headers $h -OutFile $dest | Out-Null
        $count++; $bc++; $len = (Get-Item $dest).Length; $bytes += $len
        $manifest.Add("$($b.name);$p;$len;$((Get-FileHash $dest -Algorithm SHA256).Hash.ToLower())")
      }
      Log "Storage: bucket $($b.name): $bc súborov"
    }
    Log ("Storage: {0} súborov, {1:N1} MB" -f $count, ($bytes / 1MB))
    Set-Content -Path (Join-Path $tmp 'subory-zoznam.csv') -Value $manifest -Encoding UTF8
    if ($dbObjects -and ([int]$dbObjects) -gt $count) { throw "Storage neúplný: v databáze je $dbObjects objektov, stiahnutých $count" }
  }

  Log 'Záloha hotová'
  if (Test-Path $root) { Remove-Item $root -Recurse -Force }
  Move-Item $tmp $root
  if (Test-Path $marker) { Remove-Item $marker -Force }
}
catch {
  $msg = $_.Exception.Message
  Log "CHYBA: $msg"
  $failed = "$root.CHYBA"
  if (Test-Path $failed) { Remove-Item $failed -Recurse -Force }
  Move-Item $tmp $failed
  Set-Content -Path $marker -Encoding UTF8 -Value @(
    "Záloha Rozie zlyhala $(Get-Date -Format 'dd.MM.yyyy HH:mm').",
    "Dôvod: $msg",
    "Podrobnosti: $failed\zaloha.log",
    "Oprava: spusti nastav-zalohu.ps1 (C:\Agent\rozia.sk) a potom zaloha-rozia.ps1."
  )
  Notify 'Záloha Rozie zlyhala' $msg
  exit 1
}

# 3) Rotácia: zmaž dátumové priečinky staršie ako KeepDays (nie *.CHYBA nechaj 30 dní tiež)
Get-ChildItem $OutDir -Directory | Where-Object { $_.Name -match '^\d{4}-\d{2}-\d{2}' -and $_.LastWriteTime -lt (Get-Date).AddDays(-$KeepDays) } |
  ForEach-Object { Remove-Item $_.FullName -Recurse -Force; Write-Host "Zmazané staré: $($_.Name)" }
