# Builds the transfer zip and release manifests (SBOM, checksums, local provenance).
# Requires: dist/Kirpich.exe already built by desktop/build.ps1 and a prior git commit.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$program = Get-Content -LiteralPath 'desktop/src/Program.cs' -Raw -Encoding UTF8
$m = [regex]::Match($program, 'AssemblyInformationalVersion\("([^"]+)"\)')
if (-not $m.Success) { throw 'Version not found in desktop/src/Program.cs' }
$version = $m.Groups[1].Value
$exe = Get-ChildItem -LiteralPath 'dist' -Filter '*.exe' | Select-Object -First 1
if (-not $exe) { throw 'dist/Kirpich.exe not found. Run desktop/build.ps1 first.' }

$stage = Join-Path $root 'dist\_send'
if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
New-Item -ItemType Directory -Force -Path $stage | Out-Null
try {
    Copy-Item -LiteralPath $exe.FullName -Destination (Join-Path $stage $exe.Name) -Force
    $guideName = (-join ([char[]](0x041A,0x0430,0x043A,0x0020,0x0438,0x0433,0x0440,0x0430,0x0442,0x044C))) + '.txt'
    Copy-Item -LiteralPath 'release/guide.txt' -Destination (Join-Path $stage $guideName) -Force

    Get-ChildItem -LiteralPath 'dist' -Filter '*.zip' -ErrorAction SilentlyContinue | Remove-Item -Force
    $zipName = $exe.BaseName + '-v' + $version + '.zip'
    $zipPath = Join-Path (Join-Path $root 'dist') $zipName
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [System.IO.Compression.ZipFile]::CreateFromDirectory($stage, $zipPath, [System.IO.Compression.CompressionLevel]::Optimal, $false)
} finally {
    Remove-Item -LiteralPath $stage -Recurse -Force -ErrorAction SilentlyContinue
}

$dirty = (git status --porcelain) -join ''
if ($LASTEXITCODE -eq 0) { $env:KIRPICH_DIRTY = $(if ($dirty) { 'yes' } else { 'no' }) }
node tools/release-manifest.mjs
if ($LASTEXITCODE -ne 0) { throw 'Could not generate release manifest.' }
Write-Host ("Packaged: {0}" -f (Get-ChildItem -LiteralPath 'dist' -Filter '*.zip' | Select-Object -First 1).Name)
