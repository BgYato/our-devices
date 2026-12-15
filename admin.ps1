$ErrorActionPreference = "Stop"
$root = $PSScriptRoot

# La salida de las herramientas pasa por tuberias (| Out-Host): todo en UTF-8, para que Python no falle
# con caracteres como "->" en flecha y los acentos se vean bien en esta consola.
$env:PYTHONIOENCODING = "utf-8"
$env:PYTHONUTF8 = "1"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8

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

function Test-RemoteAccessConfigured {
    # MeshCentral (perfil remote-access) solo se construye si el .env lo configura.
    return [bool](Get-EnvValue "MESHCENTRAL_HOSTNAME")
}

function Update-DockerServices {
    # Reconstruye y actualiza los contenedores: base, backend y frontend, y MeshCentral si esta configurado.
    # Devuelve $true si Docker Compose termino bien.
    $composeArgs = @()
    if (Test-RemoteAccessConfigured) {
        Write-Host "MeshCentral configurado en .env: tambien se reconstruye."
        $composeArgs += @("--profile", "remote-access", "up", "-d", "--build")
    }
    else {
        $composeArgs += @("up", "-d", "--build", "db", "backend", "frontend")
    }
    Push-Location $root
    try {
        & docker compose @composeArgs | Out-Host
        $ok = $LASTEXITCODE -eq 0
        if (-not $ok) { Write-Warning "Docker Compose termino con codigo $LASTEXITCODE." }
        return $ok
    }
    finally {
        Pop-Location
    }
}

function Invoke-InConsole {
    # Ejecuta un comando conectado directamente a esta consola, sin tuberias: las preguntas que no
    # terminan en salto de linea (como "(s/N) ") se ven al momento y el programa sabe que es interactivo.
    # Con "| Out-Host" PowerShell solo muestra lineas completas y la pregunta quedaba oculta.
    # Devuelve el codigo de salida; no escribe nada en la salida de la funcion que lo llama.
    param([string]$CommandLine, [string]$WorkingDirectory = $root)

    $process = Start-Process -FilePath "cmd.exe" -ArgumentList @("/d", "/c", $CommandLine) `
        -WorkingDirectory $WorkingDirectory -NoNewWindow -PassThru
    $null = $process.Handle  # sin esto, ExitCode puede quedar vacio al terminar
    $process.WaitForExit()
    return $process.ExitCode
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
    # Publicar = copiar la version a client-releases\ (la sirve el contenedor de la web en
    # /downloads/client/): los equipos con OurDevices 1.3.0 o posterior se actualizan solos.
    # Sin -Unattended pregunta si publicar. Devuelve $true si termino bien.
    param([switch]$Unattended, [switch]$Publish, [string]$Notes = "")

    $clientPath = Join-Path $root "our-devices-client"
    $venvPython = Join-Path $clientPath "venv\Scripts\python.exe"

    if (-not $Unattended) {
        $answer = Read-Host "Publicar esta version para que los equipos se actualicen solos? (s/N)"
        if ($answer -match '^[sSyY]') {
            $Publish = $true
            $Notes = Read-Host "Que cambio en esta version? (opcional, Enter para omitir)"
        }
    }

    Push-Location $clientPath
    try {
        if (-not (Test-Path $venvPython)) {
            Write-Host "Creando el entorno virtual del cliente..."
            & python -m venv venv | Out-Host
            if ($LASTEXITCODE -ne 0) { Write-Warning "No se pudo crear el entorno virtual (instala Python 3)."; return $false }
        }
        Write-Host "Instalando dependencias de empaquetado..."
        & $venvPython -m pip install --quiet -r requirements-build.txt | Out-Host
        if ($LASTEXITCODE -ne 0) { Write-Warning "No se pudieron instalar las dependencias."; return $false }
        $buildArgs = @("build.py")
        if ($Publish) {
            $buildArgs += "--publish"
            if ($Notes) { $buildArgs += @("--notes", $Notes) }
        }
        & $venvPython @buildArgs | Out-Host
        if ($LASTEXITCODE -ne 0) {
            Write-Warning "El empaquetado fallo (codigo $LASTEXITCODE)."
            return $false
        }
        if (-not $Unattended) { Start-Process explorer.exe (Join-Path $clientPath "dist") }
        return $true
    }
    finally {
        Pop-Location
    }
}

function Read-MobileOptions {
    # Pregunta el perfil de EAS y si instalar por USB. Devuelve @{ Profile; Install }.
    Write-Host "Perfil: 1) preview (APK para usar)  2) development (APK con Metro)  3) production (AAB para Play Store)"
    $buildProfile = switch (Read-Host "Elige 1, 2 o 3 [1]") {
        "2" { "development" }
        "3" { "production" }
        default { "preview" }
    }
    $install = $false
    if ($buildProfile -ne "production") {
        $install = (Read-Host "Instalar en el telefono conectado por USB al terminar? (s/N)") -match '^(s|si)$'
    }
    return @{ Profile = $buildProfile; Install = $install }
}

function Build-MobileApp {
    # Compila la app movil en EAS con scripts/build.mjs (revisa, muestra la URL de la API y pide confirmar,
    # salvo con -Unattended). Devuelve $true si termino bien.
    param([hashtable]$Options, [switch]$Unattended)

    $mobilePath = Join-Path $root "our-devices-mobile"
    if (-not $Options) { $Options = Read-MobileOptions }
    $buildArgs = @("run", "build:android", "--", $Options.Profile)
    if ($Options.Install) { $buildArgs += "--install" }
    if ($Unattended) { $buildArgs += "--yes" }

    Push-Location $mobilePath
    try {
        $dependenciesReady = Test-Path (Join-Path $mobilePath "node_modules")
        if ($dependenciesReady) {
            & npm.cmd ls --depth=0 2>&1 | Out-Null
            $dependenciesReady = $LASTEXITCODE -eq 0
        }
        if (-not $dependenciesReady) {
            Write-Host "Instalando o restaurando dependencias de la app movil..."
            & npm.cmd ci | Out-Host
            if ($LASTEXITCODE -ne 0) { Write-Warning "npm ci fallo."; return $false }
        }
        # Directo en la consola: build.mjs y EAS hacen preguntas (s/N, inicio de sesion, keystore...).
        $exitCode = Invoke-InConsole -CommandLine ("npm.cmd " + ($buildArgs -join " ")) -WorkingDirectory $mobilePath
        if ($exitCode -ne 0) {
            Write-Warning "El build movil termino con codigo $exitCode."
            return $false
        }
        return $true
    }
    finally {
        Pop-Location
    }
}

function Build-Everything {
    # Construye todo de una vez: primero todas las preguntas, luego cada paso sin interrupciones.
    # Si un paso falla sigue con los demas, y al final muestra un resumen.
    Write-Host "Construir TODO" -ForegroundColor Cyan
    Write-Host "  1) Docker: base, backend y web$(if (Test-RemoteAccessConfigured) { ' + MeshCentral' })"
    Write-Host "  2) Cliente de escritorio (OurDevices.exe)"
    Write-Host "  3) App movil en EAS (opcional)"
    Write-Host ""

    $publish = (Read-Host "Publicar el cliente para que los equipos se actualicen solos? (s/N)") -match '^[sSyY]'
    $notes = ""
    if ($publish) { $notes = Read-Host "Que cambio en esta version del cliente? (opcional, Enter para omitir)" }
    $mobile = $null
    if ((Read-Host "Incluir la app movil (tarda varios minutos en la nube de Expo)? (s/N)") -match '^[sSyY]') {
        $mobile = Read-MobileOptions
    }
    Write-Host ""
    Write-Host "Listo: desde aqui no pregunta nada mas." -ForegroundColor Cyan

    $results = @()
    $steps = @(
        @{ Name = "Docker"; Run = { Update-DockerServices } },
        @{ Name = "Cliente de escritorio"; Run = { Build-DesktopClient -Unattended -Publish:$publish -Notes $notes } }
    )
    if ($mobile) { $steps += @{ Name = "App movil ($($mobile.Profile))"; Run = { Build-MobileApp -Options $mobile -Unattended } } }

    foreach ($step in $steps) {
        Write-Host ""
        Write-Host "==== $($step.Name) ====" -ForegroundColor Cyan
        $timer = [System.Diagnostics.Stopwatch]::StartNew()
        $ok = $false
        try { $ok = [bool](& $step.Run | Select-Object -Last 1) }
        catch { Write-Warning $_.Exception.Message }
        $timer.Stop()
        $results += [pscustomobject]@{ Paso = $step.Name; Resultado = $(if ($ok) { "OK" } else { "FALLO" }); Tiempo = $timer.Elapsed.ToString("mm\:ss") }
    }

    Write-Host ""
    Write-Host "==== Resumen ====" -ForegroundColor Cyan
    foreach ($result in $results) {
        $color = if ($result.Resultado -eq "OK") { "Green" } else { "Red" }
        Write-Host ("  {0,-28} {1,-6} {2}" -f $result.Paso, $result.Resultado, $result.Tiempo) -ForegroundColor $color
    }
    if ($publish -and ($results | Where-Object { $_.Paso -eq "Cliente de escritorio" -and $_.Resultado -eq "OK" })) {
        Write-Host "  Cliente publicado en client-releases\ (se sirve en /downloads/client/)."
    }
}

function Show-Menu {
    Clear-Host
    Write-Host "OurDevices - panel de desarrollo y Docker"
    Write-Host "Carpeta: $root"
    Write-Host ""
    Write-Host " 1. Desarrollo local (MySQL de Windows + backend y frontend locales)"
    Write-Host " 2. Iniciar Docker (base + backend + frontend; frontend se conecta al tunel central)"
    Write-Host " 3. Reconstruir y actualizar Docker (backend, frontend y MeshCentral si esta configurado)"
    Write-Host " 4. Reiniciar contenedores Docker en ejecucion"
    Write-Host " 5. Ver estado de Docker"
    Write-Host " 6. Ver logs de un servicio Docker"
    Write-Host " 7. Detener contenedores OurDevices (conserva los datos)"
    Write-Host " 8. Empaquetar (y publicar) el cliente de escritorio (OurDevices.exe)"
    Write-Host " 9. Compilar la app movil con EAS (APK / AAB)"
    Write-Host " T. Construir TODO (Docker + cliente de escritorio + app movil)"
    Write-Host " 0. Salir"
    Write-Host ""
}

while ($true) {
    Show-Menu
    $choice = Read-Host "Selecciona una opcion"

    switch ($choice) {
        "9" {
            Build-MobileApp | Out-Null
            Read-Host "Presiona Enter para volver al menu" | Out-Null
        }
        "8" {
            Build-DesktopClient | Out-Null
            Read-Host "Presiona Enter para volver al menu" | Out-Null
        }
        { $_ -in @("T", "t") } {
            Build-Everything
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
            Update-DockerServices | Out-Null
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
            $service = Read-Host "Servicio (db, backend, frontend o meshcentral)"
            if ($service -in @("db", "backend", "frontend", "meshcentral")) {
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
