# Local regression suite used by CI and by the release workflow.
# ASCII-only on purpose: runs in Windows PowerShell 5.1 and PowerShell 7.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

foreach ($f in @('game.js', 'analytics.js', 'analytics-config.js', 'analytics/server.mjs', 'analytics/totp.mjs', 'tools/analytics-archive-maintenance.mjs', 'tools/totp.mjs', 'tests/cdp.mjs')) {
    node --check $f
    if ($LASTEXITCODE -ne 0) { throw "Syntax check failed: $f" }
}

# site-live checks the production deployment and is intentionally not part of CI.
$tests = @('archive-maintenance', 'privacy-a11y', 'mfa', 'interactions', 'music', 'mobile-audio', 'mobile', 'progress', 'shop', 'menu-return', 'web-game', 'playthrough', 'analytics', 'site-auth', 'visual')
foreach ($t in $tests) {
    Write-Host "=== $t ==="
    node "tests/$t.mjs"
    if ($LASTEXITCODE -ne 0) { throw "Test failed: $t" }
}
Write-Host 'All local tests passed.'
