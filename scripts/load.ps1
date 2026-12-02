param([int]$Count = 600, [int]$OfferedRate = 50001)
$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
    docker compose exec -T web node scripts/load.mjs $Count $OfferedRate
    if ($LASTEXITCODE) { throw 'La carga terminó con errores o con proyecciones pendientes.' }
    $containers = docker compose ps -q broker telemetry audit-analytics web
    if ($LASTEXITCODE) { throw 'No se pudieron localizar los contenedores de medición.' }
    docker stats --no-stream $containers
} finally { Pop-Location }
