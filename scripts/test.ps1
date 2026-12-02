param([ValidateSet('unit','integration','all')][string]$Suite = 'unit')
$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
    if ($Suite -in 'unit','all') {
        docker compose exec -T web npm test
        if ($LASTEXITCODE) { throw 'Fallaron las pruebas unitarias.' }
    }
    if ($Suite -in 'integration','all') {
        docker compose exec -T web npm run integration
        if ($LASTEXITCODE) { throw 'Falló la aceptación integral.' }
    }
} finally { Pop-Location }
