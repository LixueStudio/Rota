# Performance report: starts Rota with a fresh profile (window hidden behind the screen
# test harness), waits until it settles, then records start-up time and memory per process.
# Writes dist\perf-report.md and appends a line to tools\perf-history.csv.
# Exits with code 1 when memory goes over the budget, so a build can stop on it.
#
# Usage: powershell -File tools\perf.ps1 [-Root <folder with node_modules>] [-BudgetMB 400]
param([string]$Root = "$env:LOCALAPPDATA\Rota-build", [int]$BudgetMB = 400, [int]$SettleSeconds = 30)

$project = Split-Path -Parent $PSScriptRoot
$work = Join-Path $env:TEMP "rota-perf-$PID"
New-Item -ItemType Directory -Force $work | Out-Null
# A kept test profile, like a real user's: the ad-block lists are compiled once and cached,
# so the report measures normal start-ups rather than the very first one.
$profile = Join-Path $env:LOCALAPPDATA 'Rota-perf-profile'
New-Item -ItemType Directory -Force $profile | Out-Null
if (-not (Test-Path (Join-Path $profile 'settings.json'))) {
  '{"language":"tr","lastSeenVersion":"perf"}' | Set-Content (Join-Path $profile 'settings.json') -Encoding utf8
}
# Measure Rota on its own: no assistant bridge, even if Atlas & Luna happens to run on this PC
# (scripted checks trust it without asking, which would add its panel to the numbers).
$settingsFile = Join-Path $profile 'settings.json'
$s = Get-Content $settingsFile -Raw | ConvertFrom-Json
$s | Add-Member -NotePropertyName atlasLuna -NotePropertyValue $false -Force
$s | ConvertTo-Json -Depth 20 | Set-Content $settingsFile -Encoding utf8
$json = Join-Path $work 'perf.json'
$steps = @(@{ wait = $SettleSeconds * 1000 }, @{ perf = $json }) | ConvertTo-Json -Compress
$check = Join-Path $work 'check.json'
$steps | Set-Content $check -Encoding utf8

$env:ROTA_PROFILE = $profile
$env:ROTA_CHECK = $check
$electron = Join-Path $Root 'node_modules\electron\dist\electron.exe'
$p = Start-Process $electron -ArgumentList '.' -WorkingDirectory $Root -PassThru
$deadline = (Get-Date).AddSeconds($SettleSeconds + 60)
while (-not (Test-Path $json) -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 500 }
Start-Sleep 1
# Memory as Windows reports it (private bytes per process), same as Task Manager's commit size.
if (Test-Path $json) {
  $r0 = Get-Content $json -Raw | ConvertFrom-Json
  foreach ($proc in $r0.processes) {
    $gp = Get-Process -Id $proc.pid -ErrorAction SilentlyContinue
    if ($gp) { $proc.privateMB = [math]::Round($gp.PrivateMemorySize64 / 1MB) }
  }
  $r0.totalPrivateMB = ($r0.processes | Measure-Object privateMB -Sum).Sum
  $r0 | ConvertTo-Json -Depth 5 | Set-Content $json -Encoding utf8
}
if (-not $p.HasExited) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue }
Remove-Item Env:ROTA_CHECK, Env:ROTA_PROFILE -ErrorAction SilentlyContinue

if (-not (Test-Path $json)) {
  Write-Host 'Performans raporu alınamadı (Rota açılmadı).'
  exit 1
}
$r = Get-Content $json -Raw | ConvertFrom-Json
$rows = $r.processes | ForEach-Object { "| $($_.type) | $($_.privateMB) MB | $($_.cpu) % |" }
$verdict = if ($r.totalPrivateMB -le $BudgetMB) { "Bütçe içinde ($BudgetMB MB)" } else { "BÜTÇE AŞILDI ($BudgetMB MB)" }
$md = @"
# Rota performans raporu

- Sürüm: $($r.version)
- Tarih: $($r.at)
- Uygulama hazır: $($r.readyMs) ms
- İlk pencere: $($r.firstWindowMs) ms
- Toplam özel bellek: **$($r.totalPrivateMB) MB** — $verdict

| Süreç | Bellek | İşlemci |
| --- | --- | --- |
$($rows -join "`n")
"@
New-Item -ItemType Directory -Force (Join-Path $project 'dist') | Out-Null
$md | Set-Content (Join-Path $project 'dist\perf-report.md') -Encoding utf8
$hist = Join-Path $PSScriptRoot 'perf-history.csv'
if (-not (Test-Path $hist)) { 'tarih,surum,hazir_ms,ilk_pencere_ms,bellek_mb' | Set-Content $hist -Encoding utf8 }
"$($r.at),$($r.version),$($r.readyMs),$($r.firstWindowMs),$($r.totalPrivateMB)" | Add-Content $hist -Encoding utf8
Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue
Write-Host "Performans: $($r.totalPrivateMB) MB, ilk pencere $($r.firstWindowMs) ms — $verdict"
if ($r.totalPrivateMB -gt $BudgetMB) { exit 1 }
exit 0
