# Builds Rota in a copy on C: (npm and electron-builder are slow on external drives).
# Output: <project>\dist\Rota Setup <version>.exe, the portable zip, and the unpacked app in the C: copy.
param([switch]$SkipPerf)
$project = Split-Path -Parent $PSScriptRoot
$root = "$env:LOCALAPPDATA\Rota-build"
New-Item -ItemType Directory -Force $root | Out-Null
robocopy $project $root /MIR /XD node_modules dist .git /NFL /NDL /NJH /NJS | Out-Null
Push-Location $root
try {
  npm install
  if (-not (Test-Path node_modules\electron\dist\electron.exe)) { node node_modules\electron\install.js }
  # Before packaging: start-up time and memory report (dist\perf-report.md).
  if (-not $SkipPerf) {
    & (Join-Path $PSScriptRoot 'perf.ps1') -Root $root
    if ($LASTEXITCODE -ne 0) { Write-Warning 'Performans bütçesi aşıldı ya da ölçülemedi — dist\perf-report.md dosyasına bak.' }
  }
  if (Test-Path dist) { Remove-Item dist -Recurse -Force }
  npx electron-builder --win nsis zip --publish never
  New-Item -ItemType Directory -Force "$project\dist" | Out-Null
  Copy-Item dist\*.exe, dist\*.zip, dist\latest.yml "$project\dist\" -Force
} finally {
  Pop-Location
}
