# Builds Rota with Widevine DRM (Netflix, Spotify, Disney+).
#
# Standard Electron has no Widevine. castLabs publishes "Electron for Content Security"
# (ECS), the same Electron plus Widevine. Streaming services also require the app to be
# VMP-signed; castLabs signs it for free through their EVS service (account needed once).
#
# One-time setup (needs Python 3):
#   python -m pip install --upgrade castlabs-evs
#   python -m castlabs_evs.account signup      (or: reauth)
#
# Usage:  powershell -File tools\build-widevine.ps1 [-Version 45.0.0]
param([string]$Version = '45.0.0')

$project = Split-Path -Parent $PSScriptRoot
$root = "$env:LOCALAPPDATA\Rota-build-wv"
New-Item -ItemType Directory -Force $root | Out-Null
robocopy $project $root /MIR /XD node_modules dist .git /NFL /NDL /NJH /NJS | Out-Null
Push-Location $root
try {
  # Swap Electron for the castLabs build with Widevine.
  $pkg = Get-Content package.json -Raw | ConvertFrom-Json
  $pkg.devDependencies.electron = "https://github.com/castlabs/electron-releases#v$Version+wvcus"
  $pkg.build | Add-Member -Force -NotePropertyName electronDownload -NotePropertyValue @{ mirror = 'https://github.com/castlabs/electron-releases/releases/download/v' }
  $pkg | ConvertTo-Json -Depth 20 | Set-Content package.json -Encoding utf8
  npm install
  if (Test-Path dist) { Remove-Item dist -Recurse -Force }
  # Package without the installer first, sign the app with EVS, then make the installer.
  npx electron-builder --win dir --publish never
  python -m castlabs_evs.vmp sign-pkg dist\win-unpacked
  npx electron-builder --win nsis --prepackaged dist\win-unpacked --publish never
  New-Item -ItemType Directory -Force "$project\dist\widevine" | Out-Null
  Copy-Item dist\*.exe "$project\dist\widevine\" -Force
} finally {
  Pop-Location
}
