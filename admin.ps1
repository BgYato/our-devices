$ErrorActionPreference = "Stop"
$root = $PSScriptRoot

function Invoke-Compose {
    param([string[]]$ComposeArguments)

    Push-Location $root
    try {
        & docker compose @ComposeArguments
        if ($LASTEXITCODE -ne 0) {
            Write-Warning "Docker Compose termino con codigo $LASTEXITCODE."
        }
    }
    finally {
        Pop-Location
    }
}

function Test-PortInUse {
    param([int]$Port)

    return [bool](Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue)
}

function Get-EnvValue([string]$name) {
    $envFile = Join-Path $root ".env"
    if (-not (Test-Path $envFile)) { return $null }
    $line = Get-Content $envFile | Where-Object { $_ -match "^\s*$name\s*=" } | Select-Object -Last 1
    if (-not $line) { return $null }
    $value = ($line -split "=", 2)[1].Trim().Trim('"').Trim("'")
    if ($value) { return $value }
    return $null
}

function Start-LocalDevelopment {
    $backendPath = Join-Path $root "our-devices-backend"
    $frontendPath = Join-Path $root "our-devices-frontend"

    if (-not (Test-PortInUse 3306)) {
        Write-Warning "MySQL no escucha en localhost:3306. Inicia MySQL y confirma que exista la base our_devices."
        $continue = Read-Host "Abrir de todos modos las ventanas de desarrollo? (s/N)"
        if ($continue -notmatch '^(s|si)$') {
            return
        }
    }

    if (Test-PortInUse 8080) {
        Write-Warning "El puerto 8080 ya esta en uso; no iniciare otro backend."
    }
    else {
        # Start-Process hereda las variables de entorno de esta sesion.
        $adminEmails = Get-EnvValue "APP_ADMIN_EMAILS"
        if ($adminEmails) { $env:APP_ADMIN_EMAILS = $adminEmails }
        Start-Process -FilePath "powershell.exe" -WorkingDirectory $backendPath -ArgumentList @(
            "-NoExit",
            "-Command",
            "& .\mvnw.cmd spring-boot:run"
        )
        Write-Host "Backend local iniciando en http://localhost:8080"
    }

    if (Test-PortInUse 5173) {
        Write-Warning "El puerto 5173 ya esta en uso; no iniciare otro frontend."
    }
    else {
        Start-Process -FilePath "powershell.exe" -WorkingDirectory $frontendPath -ArgumentList @(
            "-NoExit",
            "-Command",
            "npm run dev"
        )
        Write-Host "Frontend local iniciando en http://localhost:5173"
    }

    Write-Host "Este modo usa la conexion MySQL local de application.yml; no usa la base de Docker."
    Write-Host "Cierra las ventanas de backend y frontend con Ctrl+C para detener el modo local."
}

function Build-DesktopClient {
    # Genera OurDevices.exe (carpeta y .zip) en our-devices-client\dist con build.py.
    $clientPath = Join-Path $root "our-devices-client"
    $venvPython = Join-Path $clientPath "venv\Scripts\python.exe"

    Push-Location $clientPath
    try {
        if (-not (Test-Path $venvPython)) {
            Write-Host "Creando el entorno virtual del cliente..."
            & python -m venv venv
            if ($LASTEXITCODE -ne 0) { Write-Warning "No se pudo crear el entorno virtual (instala Python 3)."; return }
        }
        Write-Host "Instalando dependencias de empaquetado..."
        & $venvPython -m pip install --quiet -r requirements-build.txt
        if ($LASTEXITCODE -ne 0) { Write-Warning "No se pudieron instalar las dependencias."; return }
        # Publicar = copiar la version a client-releases\ (la sirve el contenedor de la web en
        # /downloads/client/): los equipos con OurDevices 1.3.0 o posterior se actualizan solos.
        $buildArgs = @("build.py")
        $answer = Read-Host "Publicar esta version para que los equipos se actualicen solos? (s/N)"
        if ($answer -match '^[sSyY]') {
            $notes = Read-Host "Que cambio en esta version? (opcional, Enter para omitir)"
            $buildArgs += "--publish"
            if ($notes) { $buildArgs += @("--notes", $notes) }
        }
        & $venvPython @buildArgs
        if ($LASTEXITCODE -eq 0) {
            Start-Process explorer.exe (Join-Path $clientPath "dist")
        }
        else {
            Write-Warning "El empaquetado fallo (codigo $LASTEXITCODE)."
        }
    }
    finally {
        Pop-Location
    }
}

function Build-MobileApp {
    # Compila la app movil en EAS con scripts/build.mjs (revisa, muestra la URL de la API y pide confirmar).
    $mobilePath = Join-Path $root "our-devices-mobile"
    Write-Host "Perfil: 1) preview (APK para usar)  2) development (APK con Metro)  3) production (AAB para Play Store)"
    $buildProfile = switch (Read-Host "Elige 1, 2 o 3 [1]") {
        "2" { "development" }
        "3" { "production" }
        default { "preview" }
    }
    $buildArgs = @("run", "build:android", "--", $buildProfile)
    if ($buildProfile -ne "production") {
        $install = Read-Host "Instalar en el telefono conectado por USB al terminar? (s/N)"
        if ($install -match '^(s|si)$') { $buildArgs += "--install" }
    }

    Push-Location $mobilePath
    try {
        $dependenciesReady = Test-Path (Join-Path $mobilePath "node_modules")
        if ($dependenciesReady) {
            & npm.cmd ls --depth=0 | Out-Null
            $dependenciesReady = $LASTEXITCODE -eq 0
        }
        if (-not $dependenciesReady) {
            Write-Host "Instalando o restaurando dependencias de la app movil..."
            & npm.cmd ci
            if ($LASTEXITCODE -ne 0) { Write-Warning "npm ci fallo."; return }
        }
        & npm.cmd @buildArgs
        if ($LASTEXITCODE -ne 0) { Write-Warning "El build movil termino con codigo $LASTEXITCODE." }
    }
    finally {
        Pop-Location
    }
}

function Show-Menu {
    Clear-Host
    Write-Host "OurDevices - panel de desarrollo y Docker"
    Write-Host "Carpeta: $root"
    Write-Host ""
    Write-Host " 1. Desarrollo local (MySQL de Windows + backend y frontend locales)"
    Write-Host " 2. Iniciar Docker (base + backend + frontend; frontend se conecta al tunel central)"
    Write-Host " 3. Reconstruir y actualizar backend y frontend Docker"
    Write-Host " 4. Reiniciar contenedores Docker en ejecucion"
    Write-Host " 5. Ver estado de Docker"
    Write-Host " 6. Ver logs de un servicio Docker"
    Write-Host " 7. Detener contenedores OurDevices (conserva los datos)"
    Write-Host " 8. Empaquetar (y publicar) el cliente de escritorio (OurDevices.exe)"
    Write-Host " 9. Compilar la app movil con EAS (APK / AAB)"
    Write-Host " 0. Salir"
    Write-Host ""
}

while ($true) {
    Show-Menu
    $choice = Read-Host "Selecciona una opcion"

    switch ($choice) {
        "9" {
            Build-MobileApp
            Read-Host "Presiona Enter para volver al menu" | Out-Null
        }
        "8" {
            Build-DesktopClient
            Read-Host "Presiona Enter para volver al menu" | Out-Null
        }
        "1" {
            Start-LocalDevelopment
            Read-Host "Presiona Enter para volver al menu" | Out-Null
        }
        "2" {
            Invoke-Compose -ComposeArguments @("up", "-d", "db", "backend", "frontend")
            Read-Host "Presiona Enter para volver al menu" | Out-Null
        }
        "3" {
            Invoke-Compose -ComposeArguments @("up", "-d", "--build", "db", "backend", "frontend")
            Read-Host "Presiona Enter para volver al menu" | Out-Null
        }
        "4" {
            Invoke-Compose -ComposeArguments @("restart")
            Read-Host "Presiona Enter para volver al menu" | Out-Null
        }
        "5" {
            Invoke-Compose -ComposeArguments @("ps")
            Read-Host "Presiona Enter para volver al menu" | Out-Null
        }
        "6" {
            $service = Read-Host "Servicio (db, backend o frontend)"
            if ($service -in @("db", "backend", "frontend")) {
                Invoke-Compose -ComposeArguments @("logs", "--tail", "100", "-f", $service)
            }
            else {
                Write-Warning "Servicio desconocido."
                Read-Host "Presiona Enter para volver al menu" | Out-Null
            }
        }
        "7" {
            $confirm = Read-Host "Esto detiene Docker, pero conserva los datos. Continuar? (s/N)"
            if ($confirm -match '^(s|si)$') {
                Invoke-Compose -ComposeArguments @("down")
            }
            Read-Host "Presiona Enter para volver al menu" | Out-Null
        }
        "0" {
            return
        }
        default {
            Write-Warning "Opcion no valida."
            Start-Sleep -Seconds 1
        }
    }
}
