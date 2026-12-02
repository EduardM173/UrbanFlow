$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
    docker info --format '{{.ServerVersion}}'
    if ($LASTEXITCODE) { throw 'Inicia Docker Desktop antes de levantar UrbanFlow.' }
    docker compose --parallel 1 up -d --build --wait --wait-timeout 220
    if ($LASTEXITCODE) { throw 'UrbanFlow no alcanzó el estado saludable. Consulta docker compose ps y logs.' }
    docker compose ps
} finally { Pop-Location }
