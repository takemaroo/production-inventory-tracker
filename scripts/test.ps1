<#
.SYNOPSIS
  Builds the solution (0 warnings, see build.ps1) and runs the full test suite: the front end's unit tests, the
  end-to-end and accessibility tests in Edge and Chrome, and the .NET tests.

.DESCRIPTION
  The suite needs no secrets and no database setup: each test starts the API in memory with its own temporary
  SQLite file and test-only values for JWT_SIGNING_KEY, ADMIN_EMAIL and ADMIN_PASSWORD (TestApiFactory), in the
  "Testing" environment, so your own environment variables and user-secrets are never used.
  It takes about 3 to 5 minutes on the owner's machine; the performance tests run last, on their own.
  This is the run that checks the PRD's 1-second targets on the owner's machine, with nothing left out. CI runs the
  same tests, but there the 500-line shipment test (AC-55) leaves SQLite's checkpoint out of its timings and allows
  two slow rounds of 20 instead of one, because it sees GITHUB_ACTIONS=true, which only GitHub Actions sets
  (decisions #288, #312). A CI=true left in this window by some
  other tool does not change that. Close busy programs first.

  (v1.2) The web front end's tests (Vitest, a few seconds) run first, right after build.ps1 has built both parts.
  They need Node.js 24.15 or later, like the build.

  (v1.2, T-044) Then the end-to-end and accessibility tests ("npm run e2e", about half a minute): Playwright drives
  the Microsoft Edge and Google Chrome installed on this machine (nothing is downloaded) against the Release build of
  the API that build.ps1 just made. That API runs on a free local port (never 5133), in Production, on a throwaway
  database, with throwaway JWT_SIGNING_KEY, ADMIN_EMAIL and ADMIN_PASSWORD, and none of your own environment
  variables. Everything it writes is in one temporary folder, deleted at the end. Your own database, user-secrets and
  .env are never touched (src\InventoryTracker.Web\e2e\support\start-api.ts explains how).
  Use -SkipEndToEnd for a quicker run while you work; CI always runs them (decisions #240, #247).

.PARAMETER ArtifactsPath
  Optional folder for all build and test output. Passed to both the build and the test run, which must agree.

.PARAMETER SkipEndToEnd
  Skip the end-to-end and accessibility tests (Playwright). Everything else still runs.

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\test.ps1

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\test.ps1 -SkipEndToEnd

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\test.ps1 -ArtifactsPath TestResults\my-art
#>
[CmdletBinding()]
param(
    [string] $ArtifactsPath,

    [switch] $SkipEndToEnd
)

. (Join-Path $PSScriptRoot 'common.ps1')

& (Join-Path $PSScriptRoot 'build.ps1') -ArtifactsPath $ArtifactsPath

$extra = @()
if ($ArtifactsPath) { $extra = @('--artifacts-path', $ArtifactsPath) }

# The front end's unit and component tests ("vitest run": once, then exit).
Invoke-FrontEndNpm @('test')

# (v1.2, T-044) The end-to-end and accessibility tests, after Vitest and before the .NET suite. Invoke-FrontEndNpm
# throws when npm exits with a non-zero code, so a failed browser test stops this script with exit code 1, like any
# other failed step.
if ($SkipEndToEnd) {
    Write-Host 'Skipped the end-to-end and accessibility tests (-SkipEndToEnd).' -ForegroundColor Yellow
}
else {
    # With -ArtifactsPath the build writes the API somewhere else, so tell the API launcher where (its variable is
    # INVENTORY_E2E_API_DLL, e2e\support\runSettings.ts). A relative path is relative to the repository root, as it was
    # for build.ps1. Set for this window only while the tests run, then removed.
    $assemblyVariable = 'INVENTORY_E2E_API_DLL'
    if ($ArtifactsPath) {
        $artifactsFolder = if ([System.IO.Path]::IsPathRooted($ArtifactsPath)) { $ArtifactsPath } else { Join-Path $RepoRoot $ArtifactsPath }
        Set-Item -Path "Env:$assemblyVariable" -Value (Join-Path $artifactsFolder 'bin\InventoryTracker.Api\release\InventoryTracker.Api.dll')
    }
    else {
        # Without -ArtifactsPath the tests must use the build this script just made, in the usual Release folder, so a
        # value left in this window from another run (an old artifacts folder, say) is cleared first.
        Remove-Item -Path "Env:$assemblyVariable" -ErrorAction SilentlyContinue
    }
    try {
        Invoke-FrontEndNpm @('run', 'e2e')
    }
    finally {
        Remove-Item -Path "Env:$assemblyVariable" -ErrorAction SilentlyContinue
    }
}

Push-Location $RepoRoot
try {
    # --no-build: test exactly what build.ps1 just produced, rather than building a second time.
    Invoke-Checked 'dotnet' (@('test', '--solution', 'InventoryTracker.slnx', '--no-build', '--configuration', 'Release') + $extra)
    if ($SkipEndToEnd) {
        Write-Host 'All tests passed (front end and API; end-to-end tests skipped).' -ForegroundColor Green
    }
    else {
        Write-Host 'All tests passed (front end, end-to-end and API).' -ForegroundColor Green
    }
}
finally {
    Pop-Location
}
