$ErrorActionPreference = 'Stop'
& (Join-Path $PSScriptRoot 'test.ps1') -Suite integration
