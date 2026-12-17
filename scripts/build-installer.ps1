# Crée l'installateur de Couched dans target\release\bundle\nsis.
# Nécessite Rust et Node.js. L'outil de Tauri télécharge NSIS à la première utilisation.
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot)

# Le compilateur inscrit le chemin des sources dans l'exécutable : on masque le dossier personnel.
$cargo = if ($env:CARGO_HOME) { $env:CARGO_HOME } else { "$HOME\.cargo" }
$sep = [char]0x1f
$env:CARGO_ENCODED_RUSTFLAGS = @(
    "--remap-path-prefix=$HOME=~"
    "--remap-path-prefix=$cargo=cargo"
    "--remap-path-prefix=$PWD=couched"
) -join $sep

npx --yes '@tauri-apps/cli@2.13.1' build --ci
if ($LASTEXITCODE) { exit $LASTEXITCODE }
Get-ChildItem target\release\bundle\nsis\*.exe | Select-Object Name, @{ n = 'Mo'; e = { [math]::Round($_.Length / 1MB, 1) } }
