<#
.SYNOPSIS
  Run the DeepSeek Harness (DSH) plugin test suite on Windows.

.DESCRIPTION
  The suite is plain Node with the built-in test runner and needs no
  dependencies. It builds the DSH bundle into a temporary directory, so no
  installation or running harness is required.
#>
$ErrorActionPreference = 'Stop'

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$repoRoot = Resolve-Path (Join-Path $scriptDir '../..')

Write-Host '========================================'
Write-Host ' DeepSeek Harness Plugin Test Suite'
Write-Host '========================================'
Write-Host ''
Write-Host "Repository: $repoRoot"
Write-Host "Node: $(node --version)"
Write-Host ''

# Run each file in its own process: `node --test <dir>` spawns children, which
# some sandboxes forbid.
$status = 0
foreach ($testFile in Get-ChildItem -Path $scriptDir -Filter 'test-*.mjs' | Sort-Object Name) {
    Write-Host "--- $($testFile.Name)"
    node $testFile.FullName
    if ($LASTEXITCODE -ne 0) { $status = 1 }
    Write-Host ''
}

if ($status -ne 0) {
    Write-Host 'FAILED'
    exit $status
}

Write-Host 'All DSH plugin tests passed.'
