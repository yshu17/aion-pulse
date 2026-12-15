# Builds the Pulse+ release for the users: copied to local\Pulse+Release, the one tools\single_exe packs.
# The script is ASCII only on purpose: Windows PowerShell 5.1 reads files by code page.
# Usage: powershell -ExecutionPolicy Bypass -File tools\build_pulse_plus.ps1 [-Variant release] [-FetchDb]
#   -FetchDb  take the published database (release db-latest) instead of building it: for a machine without client_extract and
#           downloads (the game client files), where tools\build_pulse_db.py would write a poorer database. Such a machine never
#           publishes a database pack.
param([ValidateSet("release")][string]$Variant = "release", [switch]$FetchDb)
$ErrorActionPreference = "Stop"

$root = (Resolve-Path "$PSScriptRoot\..").Path
$launcher = Join-Path $root "launcher"
$built = Join-Path $launcher "src-tauri\target\release\tauri-app.exe"
$target = Join-Path $root "local\Pulse+Release"

# a running copy of this build holds data/pulse.db open: it is closed first (it is replaced below anyway)
Get-CimInstance Win32_Process -Filter "Name='Pulse+Local.exe'" | Where-Object { $_.ExecutablePath -like "$target\*" } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
# the one game database first (data/pulse.db, docs/ADR-002-pulse-db.md): every tab reads it, the build packs it
if ($FetchDb) {
    & python (Join-Path $root "tools\fetch_db_pack.py")
    if ($LASTEXITCODE -ne 0) { throw "fetch_db_pack failed: $LASTEXITCODE" }
} else {
    & python (Join-Path $root "tools\build_pulse_db.py")
    if ($LASTEXITCODE -ne 0) { throw "build_pulse_db failed: $LASTEXITCODE" }
    # the record of this database as a pack (data\db_pack.json, also in the program): it is compared with the newest pack on the release
    & python (Join-Path $root "tools\pack_pulse_db.py")
    if ($LASTEXITCODE -ne 0) { throw "pack_pulse_db failed: $LASTEXITCODE" }
}

# the NPC pictures (data\bestiary\icons, not in git): without them the NPC tab draws empty circles. A test build goes on, loudly.
if (-not (Test-Path (Join-Path $root "data\bestiary\icons\npc\hp-bars.png"))) {
    Write-Warning "no data\bestiary\icons: the NPC tab of this build has no pictures (copy the folder or run tools\copy_bestiary_data.py)"
}

Push-Location $launcher
# the exe keeps source paths for panic texts: they say pulse\... and ~\..., not this computer's user folder
$env:CARGO_ENCODED_RUSTFLAGS = "--remap-path-prefix=$root=pulse" + [char]0x1f + "--remap-path-prefix=$env:USERPROFILE=~"
try {
    & npx tauri build --no-bundle
    if ($LASTEXITCODE -ne 0) { throw "tauri build failed: $LASTEXITCODE" }
} finally {
    Remove-Item Env:\CARGO_ENCODED_RUSTFLAGS -ErrorAction SilentlyContinue
    Pop-Location
}

New-Item -ItemType Directory -Path $target -Force | Out-Null
$exe = Join-Path $target "Pulse+Local.exe"
Get-CimInstance Win32_Process -Filter "Name='Pulse+Local.exe'" | Where-Object { $_.ExecutablePath -like "$target\*" } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Start-Sleep -Seconds 1
if (Test-Path "$exe.old") { Remove-Item "$exe.old" -Force }
if (Test-Path $exe) { Rename-Item $exe "Pulse+Local.exe.old" }
Copy-Item $built $exe
"release build: {0} ({1:N1} MB)" -f $exe, ((Get-Item $exe).Length / 1MB)
