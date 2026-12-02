$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..')
$ref = [Guid]::NewGuid().ToString()
try {
    docker compose stop broker
    if ($LASTEXITCODE) { throw 'No se pudo detener el broker de UrbanFlow.' }
    try {
        docker compose exec -T web node tests/recovery.mjs offline $ref
        if ($LASTEXITCODE) { throw 'No se pudo persistir la operación durante el fallo controlado.' }
    } finally {
        docker compose start --wait --wait-timeout 75 broker
        if ($LASTEXITCODE) { throw 'El broker no se recuperó después de la prueba.' }
    }
    docker compose exec -T web node tests/recovery.mjs verify $ref
    if ($LASTEXITCODE) { throw 'Falló la comprobación de recuperación y deduplicación.' }
} finally { Pop-Location }
