# Ulozi ROZIA_DB_URL do premennych pouzivatela. Heslo sa zadava skryto, nikam sa nevypisuje.
$psql = 'C:\Program Files\PostgreSQL\17\bin\psql.exe'
$sec = Read-Host 'Heslo databazy Supabase (rozia-prod)' -AsSecureString
$pw = (New-Object System.Net.NetworkCredential('', $sec)).Password
if (-not $pw) { Write-Host 'Heslo je prazdne.'; exit 1 }
$env:PGPASSWORD = $pw
$env:PGCONNECT_TIMEOUT = '10'
$found = $null
foreach ($h in 'aws-0-eu-central-1.pooler.supabase.com', 'aws-1-eu-central-1.pooler.supabase.com') {
  Write-Host "Skusam $h ..."
  & $psql "host=$h port=5432 dbname=postgres user=postgres.jqrcttjkazgedzchshgg sslmode=require" -w -tAc 'select 1' | Out-Null
  if ($LASTEXITCODE -eq 0) { $found = $h; break }
}
Remove-Item Env:PGPASSWORD
if (-not $found) { Write-Host 'Pripojenie zlyhalo. Chybu vyssie posli Claudovi (heslo v nej nie je).'; exit 1 }
$url = 'postgresql://postgres.jqrcttjkazgedzchshgg:' + [uri]::EscapeDataString($pw) + "@${found}:5432/postgres?sslmode=require"
[Environment]::SetEnvironmentVariable('ROZIA_DB_URL', $url, 'User')
Write-Host 'Hotovo: ROZIA_DB_URL je ulozena a pripojenie funguje.'
