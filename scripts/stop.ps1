$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
    docker compose stop
    if ($LASTEXITCODE) { throw 'No se pudieron detener todos los contenedores de UrbanFlow.' }
} finally { Pop-Location }
