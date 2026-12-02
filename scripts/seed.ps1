$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
    docker compose --parallel 1 up -d --no-build --wait identity routing payments shared-mobility
    if ($LASTEXITCODE) { throw 'Falló la comprobación de las semillas idempotentes.' }
    docker compose exec -T routing node -e "fetch('http://localhost:3000/catalog').then(async r => {if (!r.ok) process.exit(1); const v = await r.json(); console.log({paradas:v.points.length,enlaces:v.links.length})})"
    if ($LASTEXITCODE) { throw 'No se pudo consultar la red sembrada.' }
} finally { Pop-Location }
