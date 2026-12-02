param([string]$NodePath = (Get-Command node).Source)
$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
    docker compose stop emulator
    if ($LASTEXITCODE) { throw 'No se pudo detener el emulador de UrbanFlow.' }
    try {
        $result = & $NodePath tests/hold-recovery.mjs close
        if ($LASTEXITCODE) { throw 'No se pudo comprobar la cancelación pendiente.' }
        Write-Output $result
        $operation = $result | ConvertFrom-Json
    } finally {
        docker compose start --wait --wait-timeout 75 emulator
        if ($LASTEXITCODE) { throw 'No se pudo restaurar el emulador.' }
    }
    & $NodePath tests/hold-recovery.mjs confirm $operation.tripId $operation.balance
    if ($LASTEXITCODE) { throw 'Falló la recuperación de la reserva financiera.' }
} finally { Pop-Location }
