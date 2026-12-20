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

# FFmpeg (convertit à la volée les films que WebView2 ne lit pas) : build « essentials » de gyan.dev, GPLv3.
# Téléchargé une fois dans ffmpeg\ (hors Git), vérifié par son empreinte SHA-256.
$ffVersion = '9.1'
$ffSha256 = 'b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd'
if (-not (Test-Path ffmpeg\ffmpeg.exe)) {
    $zip = Join-Path $env:TEMP "ffmpeg-$ffVersion-essentials_build.zip"
    Invoke-WebRequest "https://www.gyan.dev/ffmpeg/builds/packages/ffmpeg-$ffVersion-essentials_build.zip" -OutFile $zip
    if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $ffSha256) { Remove-Item $zip; throw 'FFmpeg : empreinte SHA-256 inattendue' }
    $tmp = Join-Path $env:TEMP "ffmpeg-$ffVersion"
    Expand-Archive $zip $tmp -Force
    New-Item -ItemType Directory -Force ffmpeg | Out-Null
    $root = Get-ChildItem $tmp -Directory | Select-Object -First 1
    Copy-Item (Join-Path $root.FullName 'bin\ffmpeg.exe') ffmpeg\
    Copy-Item (Join-Path $root.FullName 'LICENSE') ffmpeg\LICENSE.txt
    Remove-Item $zip, $tmp -Recurse -Force
}
# Ajout aux ressources de tauri.conf.json, dans un fichier : PowerShell retire les guillemets d'un JSON passé en argument.
$extra = 'target\ffmpeg.conf.json'
New-Item -ItemType Directory -Force target | Out-Null
'{"bundle":{"resources":{"ffmpeg/ffmpeg.exe":"ffmpeg/ffmpeg.exe","ffmpeg/LICENSE.txt":"ffmpeg/LICENSE.txt"}}}' | Set-Content $extra -Encoding ascii

npx --yes '@tauri-apps/cli@2.13.1' build --ci --config $extra
if ($LASTEXITCODE) { exit $LASTEXITCODE }
Get-ChildItem target\release\bundle\nsis\*.exe | Select-Object Name, @{ n = 'Mo'; e = { [math]::Round($_.Length / 1MB, 1) } }
