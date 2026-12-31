<#
  Kontrola, že denná záloha Rozie naozaj vzniká. Beží denne 9:00 a pri prihlásení.
  Ak najnovšia úspešná záloha (priečinok bez .CHYBA/.tmp) je staršia ako 36 hodín, ukáže oznámenie
  vo Windows a vytvorí ROZIA-ZALOHA-ZLYHALA.txt na Ploche. Funguje aj keď počítač v noci nebežal.
#>
$dir = if ($env:ROZIA_BACKUP_DIR) { $env:ROZIA_BACKUP_DIR } else { 'C:\Agent\rozia.sk\zalohy' }
$marker = Join-Path ([Environment]::GetFolderPath('Desktop')) 'ROZIA-ZALOHA-ZLYHALA.txt'
$ok = Get-ChildItem $dir -Directory -ErrorAction SilentlyContinue |
  Where-Object { $_.Name -match '^\d{4}-\d{2}-\d{2}$' -and (Test-Path (Join-Path $_.FullName 'databaza.dump')) } |
  Sort-Object LastWriteTime -Descending | Select-Object -First 1
$age = if ($ok) { (New-TimeSpan -Start $ok.LastWriteTime -End (Get-Date)).TotalHours } else { 99999 }
if ($age -gt 36) {
  $text = if ($ok) { "Posledná záloha je z $($ok.Name)." } else { 'Nenašla sa žiadna záloha.' }
  Set-Content -Path $marker -Encoding UTF8 -Value @("Záloha Rozie je zastaraná. $text", "Skontroluj C:\Agent\rozia.sk\zalohy a spusti nastav-zalohu.ps1 alebo zaloha-rozia.ps1.")
  try {
    [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
    [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null
    $xml = New-Object Windows.Data.Xml.Dom.XmlDocument
    $xml.LoadXml("<toast scenario='reminder'><visual><binding template='ToastGeneric'><text>Záloha Rozie je zastaraná</text><text>$text</text></binding></visual></toast>")
    $app = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe'
    [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($app).Show([Windows.UI.Notifications.ToastNotification]::new($xml))
  } catch { }
}
