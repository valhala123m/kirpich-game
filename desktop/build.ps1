# Build script for "Kirpich, kotoryy nauchilsya letat" (Windows .exe).
# Requirements: Windows, .NET Framework 4.x (csc.exe ships with Windows),
# Node.js 22+ and Microsoft.Web.WebView2 NuGet package (downloaded below if missing).
# The file is ASCII-only so it runs both in Windows PowerShell 5.1 and PowerShell 7.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$vendor = 'desktop\vendor\webview2'
$core = Join-Path $vendor 'lib\net462\Microsoft.Web.WebView2.Core.dll'
$winforms = Join-Path $vendor 'lib\net462\Microsoft.Web.WebView2.WinForms.dll'
$loader = Join-Path $vendor 'runtimes\win-x64\native\WebView2Loader.dll'

if (-not (Test-Path $core) -or -not (Test-Path $winforms) -or -not (Test-Path $loader)) {
    Write-Host 'Downloading Microsoft.Web.WebView2 1.0.4402.50 from NuGet...'
    New-Item -ItemType Directory -Force -Path 'desktop\vendor' | Out-Null
    $code = @'
const fs = require('fs');
const v = '1.0.4402.50';
fetch('https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/' + v + '/microsoft.web.webview2.' + v + '.nupkg')
  .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); })
  .then(b => { fs.writeFileSync('desktop/vendor/webview2.nupkg', Buffer.from(b)); console.log('OK', b.byteLength); })
  .catch(e => { console.error(e); process.exit(1); });
'@
    node -e $code
    if ($LASTEXITCODE -ne 0) { throw 'Could not download WebView2 SDK package.' }
    Remove-Item -Recurse -Force 'desktop\vendor\webview2' -ErrorAction SilentlyContinue
    Copy-Item 'desktop\vendor\webview2.nupkg' 'desktop\vendor\webview2.zip' -Force
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [System.IO.Compression.ZipFile]::ExtractToDirectory((Join-Path $root 'desktop\vendor\webview2.zip'), (Join-Path $root 'desktop\vendor\webview2'))
}

# Supply-chain check: the pinned NuGet package must match the SHA-512 published
# in the NuGet catalog for Microsoft.Web.WebView2 1.0.4402.50.
$nupkg = Join-Path $root 'desktop\vendor\webview2.nupkg'
if (-not (Test-Path $nupkg)) { throw 'WebView2 SDK nupkg not found; cannot verify package integrity.' }
$expectedHash = '424rmGU0W+m74G3HM6s+MvPDZa8hGdIsU87vRgVDkzKg67q5Hp2t7quzdEXWqh1KkofUHkcgwHj2dZts1fDR0Q=='
$sha = [System.Security.Cryptography.SHA512]::Create()
try { $actualHash = [Convert]::ToBase64String($sha.ComputeHash([System.IO.File]::ReadAllBytes($nupkg))) } finally { $sha.Dispose() }
if ($actualHash -ne $expectedHash) { throw 'WebView2 SDK SHA-512 mismatch. Refusing to build with an unexpected package.' }
Write-Host 'WebView2 SDK SHA-512 verified.'

if (-not (Test-Path 'desktop\app.ico')) {
    node desktop/make-icon.mjs
    if ($LASTEXITCODE -ne 0) { throw 'Could not build application icon.' }
}

$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) { throw '.NET Framework 4.x is not installed.' }
New-Item -ItemType Directory -Force -Path 'dist' | Out-Null
$out = Join-Path $root 'dist\Kirpich.exe'

$cscArgs = @(
    '/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/debug-', '/codepage:65001',
    '/win32icon:desktop\app.ico',
    '/win32manifest:desktop\app.manifest',
    "/out:$out",
    '/reference:System.dll',
    '/reference:System.Core.dll',
    '/reference:System.Drawing.dll',
    '/reference:System.Windows.Forms.dll',
    "/reference:$core",
    "/reference:$winforms",
    '/resource:index.html,index.html',
    '/resource:style.css,style.css',
    '/resource:game.js,game.js',
    '/resource:analytics-config.js,analytics-config.js',
    '/resource:analytics.js,analytics.js',
    "/resource:$loader,WebView2Loader.dll",
    "/resource:$core,WebView2.Core.dll",
    "/resource:$winforms,WebView2.WinForms.dll",
    'desktop\src\Program.cs'
)
& $csc @cscArgs
if ($LASTEXITCODE -ne 0) { throw 'C# compilation failed.' }

# Final file name in Russian: "Kirpich.exe" -> "Kirpich.exe" with Cyrillic letters.
$ruName = (-join ([char[]](0x041A, 0x0438, 0x0440, 0x043F, 0x0438, 0x0447))) + '.exe'
$final = Join-Path $root ('dist\' + $ruName)
if ($out -ne $final) {
    Copy-Item -LiteralPath $out -Destination $final -Force
    Remove-Item -LiteralPath $out -Force
}
$f = Get-Item -LiteralPath $final
Write-Host ("Done: {0} ({1:N0} bytes)" -f $f.FullName, $f.Length)
