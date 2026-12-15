# OurDevices 💻

**OurDevices** es una plataforma completa para la **gestión de dispositivos**. Consta de un **backend (API REST)**, un **cliente de escritorio en Python + PyQt6** y un **frontend web en React**, trabajando en conjunto para ofrecer una experiencia integral.

---

## 📌 Características principales
- **Backend (API en Java con Spring Boot):**
  - Usuarios de Cuenta bgyato (OIDC): valida sus access tokens y crea/vincula la cuenta local.
  - Gestión de dispositivos limitada a la cuenta autenticada.
  - Alertas por correo o Telegram cuando un dispositivo deja de reportar o se queda sin batería.
  - Heartbeat del agente con estado calculado por el servidor y telemetría más reciente.
  - Endpoints seguros y documentados.
- **Cliente de escritorio (Python + PyQt6):**
  - Panel centrado en «Este equipo»: estado del envío, último reporte, qué se comparte y métricas.
  - Agente en segundo plano que reporta cada 30 segundos con una credencial propia del equipo,
    así sigue funcionando aunque la sesión del usuario expire.
  - Bandeja del sistema con pausa del envío, inicio automático con el sistema y registros en archivo.
- **Frontend web (React/Vite):**
  - Dashboard interactivo para visualizar dispositivos.
  - Inicio de sesión centralizado y acceso por roles mediante Cuenta bgyato (OIDC).
  - Consumo directo de la API backend.
- **App móvil (Expo / React Native):**
  - Inicio de sesión con Cuenta bgyato mediante OIDC/PKCE.
  - Registro automático del teléfono y sincronización del estado de dispositivos.
  - Estado en línea, métricas y mapa con ubicaciones compartidas por dispositivo.
  - Reporte opcional en segundo plano (modo ahorro o con ubicación) con credencial propia del teléfono.

---

## 🗂️ Estructura general del proyecto
```
our-devices/
├── our-devices-backend/        # Backend (API REST con Java)
│   ├── src/
│   ├── pom.xml
│   └── ...
│
├── our-devices-client/     # Cliente de escritorio (Python + PyQt6)
│   ├── main.py
│   ├── services/
│   ├── ui/
│   └── ...
│
├── our-devices-frontend/   # Frontend web (React/Vite)
│   ├── src/
│   ├── package.json
│   └── ...
│
├── remote-access/         # MeshCentral: escritorio remoto desde el navegador (opcional)
│
├── our-devices-mobile/    # App móvil Expo (React Native + TypeScript)
│   ├── app.json / eas.json
│   ├── modules/            # módulo nativo device-metrics
│   ├── src/
│   └── ...
│
└── README.md               # Documentación general
```

---

## ⚙️ Instalación

### 🐳 Docker y Cloudflare Tunnel

Se pueden ejecutar la API, MySQL y la web con Docker Compose. El cliente de escritorio y la app móvil siguen ejecutándose en sus dispositivos; para conectarlos remotamente, configura su URL de API con el dominio público del túnel.

1. Instala e inicia Docker Desktop.
2. En la raíz del repositorio, crea el archivo `.env` a partir de la plantilla:

   ```powershell
   Copy-Item .env.example .env
   ```

3. En `.env`, establece una contraseña segura para MySQL. Genera otra contraseña distinta para `MYSQL_PASSWORD`: es la del usuario `MYSQL_USER` con el que se conecta la API (en lugar de `root`). Si quieres administrar el catálogo de tipos de dispositivo, pon tu correo en `APP_ADMIN_EMAILS`. No compartas ni subas `.env` al repositorio: contiene secretos.
4. Asegúrate de que el proyecto central `cloudflare-tunnel` esté iniciado: crea la red externa
   `cloudflare-tunnel` que comparten los proyectos publicados. Luego construye e inicia OurDevices:

   ```powershell
   docker compose up --build -d
   ```

   La web queda disponible localmente en `http://localhost:8081`. MySQL y la API solo son accesibles dentro de la red de Docker; Nginx publica y reenvía las rutas de API necesarias. Si el 8081 está ocupado, define `WEB_PORT` en `.env` (por ejemplo `WEB_PORT=8082`) y ajusta la URL de `docker` en `environments.local.json` (ver [Ambientes](#-ambientes-y-direcciones)). Para usar el cliente de escritorio contra esta instalación, elige **Docker local** en su selector de servidor.
5. El túnel se administra por separado desde el proyecto central `cloudflare-tunnel`. Su token permanece únicamente en el `.env` de ese proyecto; OurDevices no necesita copiarlo ni iniciar otro `cloudflared`. En Cloudflare Zero Trust, configura el **Public Hostname** de OurDevices con el origen `http://ourdevices-frontend:80`. El servicio `frontend` se conecta a la red externa central con ese alias; la API y MySQL permanecen en la red privada de OurDevices.

   Tu dominio servirá la web y la API bajo el mismo origen, usando HTTPS administrado por Cloudflare. Pon `https://tu-dominio` en el ambiente `production` de `environments.json`: lo usan el ejecutable del cliente y los builds de la app móvil, así llaman a la API aunque estén fuera de tu red. No configures un hostname público que apunte directamente a MySQL ni publiques el puerto 8080.

#### Actualizar una instalación existente

- **Usuario de MySQL:** MySQL solo crea `MYSQL_USER` cuando inicializa un volumen vacío. Si `mysql_data` ya existe y agregas `MYSQL_USER`/`MYSQL_PASSWORD` al `.env`, crea el usuario a mano antes de reiniciar la API (sin esas variables la API sigue usando `root`):

  ```powershell
  docker compose exec db mysql -uroot -p -e "CREATE USER 'our_devices'@'%' IDENTIFIED BY 'la-misma-MYSQL_PASSWORD'; GRANT ALL PRIVILEGES ON our_devices.* TO 'our_devices'@'%';"
  docker compose up -d backend
  ```

- **Cuenta bgyato:** web, escritorio y móvil usan OIDC con Authorization Code + PKCE; OurDevices ya no tiene login, registro ni contraseñas propios (se eliminaron `/auth/login`, `POST /users` y los endpoints de cambio de contraseña). Perfil y credenciales se administran desde Cuenta bgyato. Las cuentas locales existentes se vinculan solas la primera vez que su dueño entra con el mismo correo verificado. `JWT_KEY` ya no se usa: puedes quitarla del `.env`.
- **Sesiones largas:** los clientes piden `offline_access` y renuevan el access token (1 h) con el refresh token de Cuenta bgyato, que rota en cada uso. Cerrar sesión lo revoca. Requiere Cuenta bgyato con refresh tokens (rama `feat/refresh-tokens` o posterior); con una versión anterior simplemente no se entrega y los clientes piden login al vencer el token, como antes.

Para detener los contenedores de OurDevices, usa `docker compose down`. Esto no detiene el túnel central ni elimina la red externa. Los datos sobreviven en el volumen `mysql_data`; para eliminarlos permanentemente habría que borrar también ese volumen.

### 🧰 Panel de desarrollo y Docker en Windows

Puedes abrir el panel interactivo desde PowerShell, en la raíz del proyecto:

```powershell
.\admin.ps1
```

Si la política de ejecución de PowerShell bloquea el script, puedes permitirlo solo para ese proceso:

```powershell
powershell -ExecutionPolicy Bypass -File .\admin.ps1
```

La opción **Desarrollo local** abre ventanas separadas para el backend y el frontend. El backend toma `APP_ADMIN_EMAILS`, si existe, del `.env` de la raíz. El backend usa la conexión local que ya está en `our-devices-backend/src/main/resources/application.yml` (`localhost:3306`, base `our_devices`, usuario `root`); asegúrate de que tu MySQL de Windows esté iniciado y que las credenciales coincidan. El frontend usa `http://localhost:8080` como API y queda en `http://localhost:5173`. Este modo no usa ni modifica la base de datos del volumen Docker.

La opción **T · Construir TODO** hace todas las preguntas al principio (publicar el cliente y sus notas, incluir la app móvil, perfil y si instalarla) y luego, sin interrupciones: reconstruye Docker (base, backend, web y MeshCentral si `MESHCENTRAL_HOSTNAME` está en `.env`), empaqueta el cliente de escritorio (y lo publica en `client-releases/` si lo pediste) y compila la app móvil en EAS. Si un paso falla sigue con los demás y al final muestra un resumen con el resultado y el tiempo de cada uno.

Las demás opciones permiten iniciar, reconstruir, reiniciar, consultar logs o detener los contenedores de OurDevices. El túnel central se administra desde su propio proyecto y no se detiene desde este panel. Detener Docker conserva `mysql_data`; no uses `docker compose down -v` salvo que quieras borrar permanentemente la base de datos de Docker.

### 💻 Cliente de escritorio
```bash
cd our-devices-client
python -m venv venv
venv\Scripts\activate
pip install -r requirements.txt
python main.py
```

La ventana muestra primero **Este equipo**: si está enviando su estado, cuándo fue el último reporte, qué comparte (ubicación y nombre de la red Wi-Fi) y sus métricas. A la derecha aparecen **Mis otros dispositivos**, con un acceso a su detalle en la web. El servidor sale de `environments.json`: desde el código usa `local` y el ejecutable empaquetado usa `production`. Se cambia en **Configuración → Avanzado → Cambiar servidor…**, o en el login con el enlace **Cambiar** junto al servidor, entre los ambientes o una URL personalizada, con un botón para probar la conexión. Cambiar de servidor cierra la sesión y desvincula el equipo. **En el ejecutable el selector está oculto** para los usuarios finales: se muestra al abrirlo con la variable `OURDEVICES_ADVANCED=1` (en Windows, `set OURDEVICES_ADVANCED=1` y luego `OurDevices.exe` desde esa consola). La variable `OURDEVICES_ENV` elige el ambiente al arrancar; `OURDEVICES_API_URL` y `OURDEVICES_WEB_URL` fijan una dirección y bloquean el selector.

Al iniciar sesión, el cliente vincula el equipo con la cuenta y recibe una **credencial propia del equipo** (`POST /devices/{id}/agent-token`). El agente reporta con ella (`Authorization: Device …`), que solo permite enviar el estado de ese equipo; por eso sigue funcionando aunque la sesión del usuario expire. Cerrar sesión o eliminar el equipo desde la web anula la credencial. Por defecto, cerrar la ventana deja el agente en la **bandeja del sistema**; desde allí se puede pausar el envío, abrir el panel web o salir. En **Configuración** se gestionan la privacidad, el inicio automático con el sistema (arranca solo en la bandeja con `--background`) y el uso en segundo plano, y se puede abrir la carpeta de registros. Abrir la app una segunda vez muestra la ventana ya abierta.

#### 📦 Generar el ejecutable
```bash
cd our-devices-client
venv\Scripts\activate            # Linux/macOS: source venv/bin/activate
pip install -r requirements-build.txt
python build.py
```
O, en Windows, la opción **8** de `admin.ps1`, que crea el entorno si falta, instala lo necesario y abre la carpeta del resultado.

`build.py` usa PyInstaller y deja en `our-devices-client/dist/`:
- la carpeta `OurDevices/` con `OurDevices.exe` (sin consola, con el icono de la app) y `environments.json` al lado;
- un `.zip` listo para entregar, por ejemplo `OurDevices-1.3.0-windows-amd64.zip`.

Antes de comprimir, el script ejecuta el ejecutable con `--self-test`: comprueba que tiene sus archivos y que apunta a producción, sin abrir ventanas. El ejecutable se genera para el sistema donde corres el script: el `.exe` se genera en Windows. La versión sale de `version.py`; súbela antes de cada entrega. `build/` y `dist/` están en `.gitignore`.

#### 🔄 Publicar una versión (actualización automática)
Desde la 1.3.0, el cliente empaquetado se actualiza solo: al iniciar y cada 6 horas lee
`<web>/downloads/client/latest.json` de su servidor, descarga el `.zip` de su sistema, verifica su SHA-256,
se cierra, reemplaza sus archivos (con respaldo; conserva el `environments.json` editado) y se vuelve a abrir.
Con la ventana cerrada lo hace sin preguntar (se puede desactivar en **Configuración → Actualizaciones**);
con la ventana abierta avisa y espera a **Reiniciar y actualizar**. Si la carpeta del programa no admite
escritura (por ejemplo, `C:\Program Files`), avisa para descargarla desde la web.

1. Sube `APP_VERSION` en `our-devices-client/version.py`.
2. Si el servidor Docker corre en el mismo equipo donde compilas: opción **8** de `admin.ps1` y responde «s»
   a publicar (o `python build.py --publish --notes "Qué cambió"`). Deja la versión en `client-releases/`,
   junto a `compose.yaml`, que el contenedor de la web sirve en `/downloads/client/`: no hace falta reiniciar.
3. Si el servidor es otro equipo: `python build.py` y copia el contenido de `dist/releases/` (el `.zip` y
   `latest.json`) a `client-releases/` en el servidor.

El panel web muestra el enlace **Descargar app de escritorio (Windows)** con la última versión publicada.
Los equipos con la 1.2.0 o anterior se actualizan a mano una vez (no traen el actualizador).

### 🌐 Frontend
```bash
cd our-devices-frontend
npm install
npm run dev
```

### 📱 App móvil (Expo + development build)

#### 1. Instalar y configurar
```bash
cd our-devices-mobile
npm install
```

Sin `.env`, la app usa el ambiente de `environments.json` indicado por `APP_ENV` (por defecto `production`). Para probar contra tu PC, copia `.env.example` a `.env` y pon en `EXPO_PUBLIC_API_URL` la dirección LAN del equipo donde corre el backend, por ejemplo `http://192.168.1.50:8081` para la web de Docker (en Windows consulta la IPv4 Wi-Fi con `ipconfig`; en Linux, `ip -4 addr`). El teléfono y el computador deben estar en la misma red; `localhost` en el teléfono apunta al teléfono, no al computador. Permite el puerto 8080 en el firewall si es necesario. Para usar el backend público, pon `https://ourdevices.bgyato.com`.

#### 2. Desarrollo diario
```bash
npm start              # inicia Metro; abre la app OurDevices (development build) en el teléfono
npm run typecheck      # revisión de tipos (tsc --noEmit)
npm run lint           # ESLint (expo lint)
npx expo-doctor        # diagnostica dependencias y configuración
npx expo install <paquete>   # SIEMPRE así para agregar paquetes: elige la versión compatible con el SDK
npx expo install --fix       # corrige versiones incompatibles con el SDK
```
Corre `typecheck` y `lint` antes de cada commit. Si Metro muestra datos viejos, reinícialo limpiando la caché con `npx expo start --clear`.

> **Expo Go ya no es suficiente.** La app usa un módulo nativo propio (SSID y volumen), mapa con WebView y tareas en segundo plano (`expo-task-manager`, `expo-background-task`, ubicación en segundo plano). Nada de eso funciona en Expo Go: necesitas un **development build**, una app instalable compilada para OurDevices.

#### 3. ¿Cuándo hay que generar un build nuevo?
Solo los cambios en **JavaScript/TypeScript** (`src/`) se ven al instante con `npm start` en un development build. Genera e instala un build nuevo cuando cambies algo **nativo**:
- agregaste o actualizaste un paquete con código nativo (`npx expo install ...`);
- cambiaste `app.json` (permisos, plugins, nombre, icono, versión);
- cambiaste `modules/device-metrics` (Kotlin/Swift);
- actualizaste el SDK de Expo.

Los APK `preview` y `production` no se conectan a Metro, así que **cualquier** cambio (incluso solo JS) requiere un build nuevo para verse en ellos.

#### 4. Compilar en la nube con EAS (recomendado)
EAS compila en los servidores de Expo, sin Android Studio ni Xcode. El proyecto ya incluye su ID de EAS y tres perfiles en `eas.json`.

**Con el script** (Windows, Linux y macOS), o con la opción **9** de `admin.ps1`:
```bash
cd our-devices-mobile
npm run build:android                          # perfil preview: APK para usar la app
npm run build:android -- development           # APK con cliente de desarrollo (Metro)
npm run build:android -- production            # AAB para Google Play
npm run build:android -- preview --install     # espera el APK, lo descarga a dist/ y lo instala por USB
npm run build:android -- preview --dry-run     # solo revisa y muestra qué compilaría
```
Antes de compilar, el script revisa tipos y lint, inicia sesión en EAS si hace falta, muestra la URL de la API que quedará dentro de la app (la de `environments.json`, ignorando tu `.env`) y avisa de cambios sin commit, que EAS también incluye. Luego pide confirmación. Otras opciones: `--skip-checks`, `--yes` y `npm run build:ios`. `--install` necesita `adb` y un solo teléfono con la depuración USB activada; no sirve con `production` (un `.aab` no se instala directo). El **primer** build, que crea la clave de firma, hazlo sin `--install`: ese paso es interactivo.

**Con los comandos de EAS directamente:**

| Perfil | Genera | Para qué |
|---|---|---|
| `development` | APK con cliente de desarrollo | Programar: se conecta a Metro (`npm start`). APK más grande. |
| `preview` | APK release | Instalar y usar la app normalmente. Sin Metro. |
| `production` | Android App Bundle (`.aab`) | Publicar en Google Play. |

Linux/macOS:
```bash
cd our-devices-mobile
npx eas-cli@latest login                                            # una sola vez
npx eas-cli@latest build --platform android --profile development   # build de desarrollo
npx eas-cli@latest build --platform android --profile preview       # APK para uso normal
npx eas-cli@latest build --platform android --profile production    # AAB para Play Store
npx eas-cli@latest build:list --platform android --limit 5          # builds recientes y sus enlaces
```

Windows (PowerShell), con una caché de npm aparte para evitar errores de permisos:
```powershell
cd our-devices-mobile
$easCache = Join-Path $env:TEMP 'ourdevices-eas-npm-cache'
npm exec --yes --cache="$easCache" --package=eas-cli@latest -- eas login
npm exec --yes --cache="$easCache" --package=eas-cli@latest -- eas build --platform android --profile development
npm exec --yes --cache="$easCache" --package=eas-cli@latest -- eas build --platform android --profile preview
```

- Cada perfil de `eas.json` solo fija `APP_ENV` (hoy los tres usan `production`); la URL sale de `environments.json`, que EAS sube junto con el repositorio. El `.env` local está en `.gitignore`, así que no se sube ni afecta los builds en la nube. Revisa qué URL quedará con `APP_ENV=production npx expo config --type public`.
- La primera compilación puede pedir configurar las credenciales de Android: deja que EAS genere la clave de firma. Usa siempre la misma cuenta de EAS, o los APK nuevos no se podrán instalar encima de los anteriores.
- La versión del build se gestiona en EAS (`appVersionSource: remote`); no hace falta subir `versionCode` a mano.
- Para iOS: `npx eas-cli@latest build --platform ios --profile development`. Requiere una cuenta de Apple Developer; el entitlement de Wi-Fi y la ubicación «Siempre» necesitan un dispositivo físico.

#### 5. Instalar el build en el teléfono
Al terminar, EAS muestra un enlace y un código QR: ábrelo desde el teléfono, descarga el APK e instálalo (Android pedirá permitir instalaciones desde el navegador). Con el teléfono conectado por USB y la depuración USB activada también puedes:
```bash
adb install -r ruta/al/archivo.apk     # -r reemplaza la versión instalada conservando los datos
adb uninstall com.bgyato.ourdevicesmobile   # si la firma no coincide (borra los datos locales, no los de tu cuenta)
```
Si Android no deja instalar `preview` encima de `development` (o al revés) por diferencia de firma, desinstala la anterior primero.

Con un build `development` instalado: ejecuta `npm start` en el computador y abre **OurDevices** en el teléfono; si no encuentra Metro automáticamente, escanea el QR de la terminal o escribe la URL que muestra (`http://<IP-del-PC>:8081`). Ambos deben estar en la misma red.

#### 6. Compilar localmente (opcional)
Requiere Android Studio con el SDK de Android y el JDK que indique la [guía de entorno de Expo](https://docs.expo.dev/get-started/set-up-your-environment/). Genera las carpetas nativas `android/` e `ios/` (no se versionan ni se editan a mano: se regeneran desde `app.json`):
```bash
npm run android                          # = npx expo run:android, compila e instala en el teléfono/emulador
npx expo prebuild --clean                # regenera android/ e ios/ tras cambiar app.json o plugins
```
En Windows, el compilador nativo CMake/Ninja puede fallar; en ese caso usa EAS.

#### 7. Reporte en segundo plano
En **Ajustes → Segundo plano** se elige cómo reporta el teléfono con la app cerrada:
- **Solo con la app abierta:** reporta cada 30 s en primer plano; al minimizarla aparece *Desconectado*.
- **Ahorro:** el sistema despierta la app cada 15 minutos o más para enviar batería y tipo de red. Sin notificación. Aparece como *Segundo plano*.
- **Ubicación en segundo plano:** además envía la ubicación aproximada al moverse ~200 m. Requiere *Compartir ubicación* y el permiso «Permitir todo el tiempo»; en Android muestra una notificación fija.

Las tareas usan una credencial propia del teléfono (`POST /devices/{id}/agent-token`), así que siguen funcionando aunque la sesión de 24 h expire; cerrar sesión las detiene y revoca la credencial. Para probarlas:
- Usa un teléfono real (los emuladores y simuladores no las ejecutan de forma fiable).
- Para forzar la tarea periódica sin esperar 15 min (solo en builds `development`), llama temporalmente a `BackgroundTask.triggerTaskWorkerForTestingAsync()` desde la app.
- Para ver los registros de las tareas en Android: `adb logcat | grep -i -E "ourdevices|ReactNativeJS"`.
- Fabricantes con ahorro de batería agresivo (Xiaomi, Samsung, Huawei, Oppo) retrasan o cancelan estas tareas: en los ajustes del teléfono quita la optimización de batería para OurDevices.
- Si se publica en Google Play o App Store, la ubicación en segundo plano exige una declaración y justificación ante la tienda.

#### Qué reporta la app
La app inicia sesión con Cuenta bgyato (donde también se crea la cuenta), registra este teléfono como tipo **Móvil** y envía batería, memoria RAM total y almacenamiento disponible/total cada 30 segundos mientras está abierta en primer plano. La lista muestra cada dispositivo de forma compacta y permite desplegar sus detalles; los equipos activos aparecen primero. **Ajustes → Privacidad y permisos** reúne las opciones independientes para compartir la ubicación y el nombre de red Wi-Fi; el nombre SSID nunca incluye la contraseña. La app reporta también el tipo de conexión y el volumen de salida. La ubicación se elimina del servidor al desactivarla. El permiso de ubicación que el sistema exige para leer el SSID no activa el envío de coordenadas. En Android, “Wi-Fi” indica el tipo de conexión; el nombre solo se reporta si activas compartir SSID, concedes permiso de ubicación y mantienes encendido el servicio de ubicación del teléfono. El sistema también puede ocultarlo; en ese caso se verá “nombre no disponible”. En segundo plano solo se envían batería, tipo de red y ubicación; el servidor conserva el resto de métricas del último reporte completo. CPU y uso de memoria no están disponibles de forma fiable en móviles. Android e iOS no proporcionan a una app normal la dirección MAC física fiable del teléfono; Android puede devolver una MAC aleatoria o enmascarada y iOS restringe ese dato. El mapa móvil usa OpenStreetMap y necesita conexión a internet; no requiere clave de Google Maps.

Los dispositivos se registran automáticamente desde el cliente de escritorio o la app móvil al iniciar sesión; la web no permite crear registros manuales. En la web, la portada presenta tarjetas compactas y de tamaño uniforme, con las conexiones activas primero; **Ver detalles** abre el mapa y las métricas y especificaciones que el equipo realmente reportó. **Mapa general** reúne en un mapa interactivo de OpenStreetMap las últimas ubicaciones compartidas por tus dispositivos, con la hora de cada reporte y acceso a sus datos individuales. Los campos sin datos y los valores marcadores de hardware desconocido se ocultan. En el cliente de escritorio, abre **Configuración** para gestionar el uso en segundo plano y activar por separado **Compartir la ubicación de este equipo** y **Compartir el nombre de la red Wi-Fi**; compartir datos está desactivado por defecto. La ubicación solicita permiso a Windows y solo se consulta cuando está activada. La precisión real depende de los servicios de ubicación y sensores disponibles en el equipo, por lo que un PC sin GPS puede reportar una zona aproximada. En otras plataformas de escritorio la ubicación nativa aún no está disponible.

---

## ⚡ Comandos esenciales

| Tarea | Comando |
|---|---|
| Levantar API + MySQL + web | `docker compose up --build -d` |
| Redesplegar solo la API tras cambios | `docker compose up --build -d backend` |
| Ver logs de la API | `docker compose logs -f backend` |
| Tests del backend (sin Java local) | `docker run --rm -v "$PWD/our-devices-backend":/src -v "$HOME/.m2":/root/.m2 -w /src maven:3.9.9-eclipse-temurin-21 mvn -B test` |
| Web en desarrollo / build | `cd our-devices-frontend && npm run dev` · `npm run build` |
| Móvil en desarrollo | `cd our-devices-mobile && npm start` |
| Revisar el móvil | `npm run typecheck && npm run lint` |
| Build móvil de desarrollo | `npm run build:android -- development` |
| APK para uso normal | `npm run build:android` (añade `-- preview --install` para instalarlo por USB) |
| Bundle para Play Store | `npm run build:android -- production` |
| Instalar un APK por USB | `adb install -r archivo.apk` |
| Ejecutable del cliente de escritorio | `cd our-devices-client && python build.py` (con el venv activo y `requirements-build.txt`) |
| Cliente apuntando a Docker local | `OURDEVICES_ENV=docker python main.py` |
| Web en desarrollo contra Docker | `API_ENV=docker npm run dev` |

El test `contextLoads` del backend necesita una base MySQL accesible; los demás corren sin base de datos.

---

## ▶️ Uso
1. Inicia primero el **backend** (API).
2. Abre el **frontend** en el navegador (`http://localhost:5173`).
3. Corre el **cliente de escritorio** en paralelo (`python main.py`).
4. Inicia sesión en web, escritorio o móvil con **Cuenta bgyato** y comienza a gestionar dispositivos 🚀.

El cliente web y los clientes nativos usan Authorization Code + PKCE; no guardan contraseñas de Cuenta bgyato. Para desarrollo, registra en la aplicación OIDC los redirect URI web y de escritorio que aparecen en sus configuraciones, además de `com.bgyato.ourdevicesmobile://oidc/callback` y `com.bgyato.ourdevicesmobile://oidc/logout` para móvil. Los redirect URI nativos usan un esquema reverse-DNS y deben registrarse de forma exacta.

---

## 🛠️ Configuración

### 🌍 Ambientes y direcciones
Las direcciones de cada ambiente están en **un solo archivo**, `environments.json` (raíz del repositorio):

| Ambiente | Para qué | API | Web |
|---|---|---|---|
| `production` | Ejecutable del cliente y builds de la app móvil | `https://ourdevices.bgyato.com` | igual |
| `docker` | La instalación con Docker Compose en tu equipo | `http://localhost:8081` | igual |
| `local` | Backend con Maven (8080) y web con Vite (5173) | `http://localhost:8080` | `http://localhost:5173` |

En Docker y producción la web y la API comparten origen (nginx reenvía la API), por eso ambas URL son iguales.

Quién lo usa y cómo elige el ambiente:
- **Cliente de escritorio:** selector en Configuración → Avanzado (o en el login). Por defecto `local` desde el código y `production` empaquetado; `OURDEVICES_ENV` lo cambia al arrancar.
- **App móvil:** `APP_ENV` (cada perfil de `eas.json` lo fija); `EXPO_PUBLIC_API_URL` en `.env` lo reemplaza para desarrollo.
- **Web:** en Docker y producción usa el mismo origen, no necesita nada. En desarrollo, el proxy de Vite apunta al ambiente `local`; `API_ENV=docker npm run dev` usa otro y `API_PROXY_TARGET` fija una dirección.
- **Docker Compose:** el puerto de la web sale de `WEB_PORT` en `.env` (por defecto 8081) y los orígenes CORS de `APP_CORS_ALLOWED_ORIGINS`.

**Ajustes de un solo equipo:** crea `environments.local.json` junto a `environments.json` con solo lo que cambia; está en `.gitignore`. Por ejemplo, si tu Docker usa otro puerto:
```json
{ "docker": { "api_url": "http://localhost:8082", "web_url": "http://localhost:8082" } }
```
Al empaquetar el cliente, `build.py` copia `environments.json` junto al ejecutable; se puede editar allí sin recompilar.

### 📈 Monitoreo desde el panel de servicios
El panel de servicios (`panel-servicios`) comparte con la web la red `cloudflare-tunnel`, así que consulta OurDevices por la red interna de Docker (`http://ourdevices-frontend`), sin pasar por Cloudflare:

| Endpoint | Acceso | Para qué |
|---|---|---|
| `GET /actuator/health` | público, sin detalles | `{"status":"UP"}` si la API y MySQL responden; 503 si no. |
| `GET /internal/stats` | red interna + `APP_STATS_TOKEN` | Conteos agregados: usuarios, dispositivos (total, en línea, segundo plano, reportaron en 1 h / 24 h, batería baja, por tipo) y hora del último reporte. Sin nombres, correos ni ubicaciones. |
| `GET /internal/reports-health` | red interna + `APP_STATS_TOKEN` | 200 mientras algún dispositivo reporte; **503** si nadie reporta hace más de `APP_STATS_MAX_SILENCE_MINUTES` (180 por defecto). Sin dispositivos responde 200 (`NO_DEVICES`). |

La credencial va en la cabecera `X-Stats-Token` o en `?token=`. Sin `APP_STATS_TOKEN`, o con una incorrecta, `/internal/*` responde 404. nginx además devuelve 404 a cualquier petición a `/internal/` que llegue por Cloudflare (trae `CF-Connecting-IP`) y no registra esas peticiones en el log de acceso.

Configuración en el panel:
1. Genera la credencial (`openssl rand -hex 32`). Ponla en `APP_STATS_TOKEN` (en el `.env` de OurDevices) y en `OURDEVICES_STATS_TOKEN` (en el del panel), y reinicia ambos.
2. En el `.env` del panel: `OURDEVICES_STATS_URL=http://ourdevices-frontend/internal/stats`. Esto activa la tarjeta «OurDevices» del resumen.
3. Crea dos servicios HTTP en el panel:
   - **OurDevices API:** `http://ourdevices-frontend/actuator/health`, palabra clave `UP`.
   - **OurDevices reportes:** `http://ourdevices-frontend/internal/reports-health?token=<credencial>`. Avisa cuando los dispositivos dejan de reportar, aunque la web siga arriba.

### 🖥️ Acceso remoto (MeshCentral)

Con [MeshCentral](https://github.com/Ylianst/MeshCentral) (Apache-2.0) el equipo que vas a controlar lleva un agente y tú entras **desde cualquier navegador**, sin instalar nada donde estás. Corre en el servicio `meshcentral` del `compose.yaml` (carpeta `remote-access/`), con el perfil `remote-access`: no arranca hasta que lo pidas.

- **Sin `cloudflared` propio:** se publica por el túnel central. El servicio entra a la red `cloudflare-tunnel` con el alias `ourdevices-meshcentral` y no publica puertos.
- **Login con Cuenta bgyato:** el login local de MeshCentral queda oculto. El superadmin de Cuenta bgyato y quien tenga el rol `admin` en la app administran MeshCentral; los demás entran como usuario normal y solo ven su propio grupo.
- **Dentro de Our Devices:** la web muestra el escritorio en un iframe. MeshCentral solo se deja enmarcar por `MESHCENTRAL_FRAME_ORIGINS` (por defecto `https://ourdevices.bgyato.com`), y la CSP de la web solo permite enmarcar `https://${MESHCENTRAL_HOSTNAME}`. El inicio de sesión pasa de largo con la sesión de Cuenta bgyato (hace falta Cuenta bgyato con soporte de apps enmarcadas).
- **Configuración:** `config.json` se genera en cada arranque desde `remote-access/config.template.json` y las variables `MESHCENTRAL_*` del `.env`. No lo edites dentro del volumen: cambia la plantilla y reconstruye.

#### Montarlo

1. **Subdominio en el túnel central.** En Cloudflare Zero Trust, en tu túnel, añade un **Public Hostname**: `remote.bgyato.com` (o el que elijas) → servicio `HTTP` → `ourdevices-meshcentral:4430`.
2. **App en Cuenta bgyato.** En el servidor de auth:
   ```bash
   docker exec -it auth-bgyato node scripts/create-app.js --name "Acceso remoto" \
     --redirect https://remote.bgyato.com/auth-oidc-callback \
     --logout https://remote.bgyato.com/login --home https://remote.bgyato.com/ \
     --access all --roles admin,user --role user
   ```
   Imprime `AUTH_CLIENT_ID` y `AUTH_CLIENT_SECRET` (el secreto se muestra una sola vez). También puedes crearla desde **Aplicaciones** en la web de Cuenta bgyato: confidencial, con esas mismas URLs. El superadmin de Cuenta bgyato ya entra como administrador; a otras personas dales acceso a la app desde Cuenta bgyato (rol `admin` o `user`).
3. **Variables en el `.env` de Our Devices:**
   ```env
   MESHCENTRAL_HOSTNAME=remote.bgyato.com
   MESHCENTRAL_OIDC_ISSUER=https://auth.bgyato.com
   MESHCENTRAL_OIDC_CLIENT_ID=<AUTH_CLIENT_ID>
   MESHCENTRAL_OIDC_CLIENT_SECRET=<AUTH_CLIENT_SECRET>
   MESHCENTRAL_SESSION_KEY=<openssl rand -hex 32>
   MESHCENTRAL_SERVICE_PASSWORD=<openssl rand -hex 32>
   ```
   `MESHCENTRAL_SERVICE_PASSWORD` es la cuenta de servicio (`ourdevices-service`) con la que el backend crea un grupo por usuario; MeshCentral la crea o actualiza al arrancar. Después de ponerla (o de cambiar `MESHCENTRAL_HOSTNAME`), reconstruye también el backend y la web: `docker compose up -d --build backend frontend` (la web lleva el dominio en su CSP).
4. **Arrancar:**
   ```bash
   docker compose --profile remote-access up -d --build meshcentral
   docker compose logs -f meshcentral
   ```
   El primer arranque genera certificados y descarga los agentes (~100 MB) al volumen `our-devices_meshcentral-data`; tarda unos minutos.
5. **Entrar** en `https://remote.bgyato.com` → **Entrar con Cuenta bgyato**.
   Con `--access all`, todo usuario de Cuenta bgyato puede entrar (cada uno ve solo su propio grupo). Si prefieres elegir quién, usa `--access restricted` y da acceso desde Cuenta bgyato.

#### Añadir un equipo y conectarte

- **Añadir (automático):** en el cliente de escritorio, **Configuración → Privacidad → Permitir el acceso remoto**. El backend crea (la primera vez) el grupo `Our Devices · <usuario>` y el cliente descarga e instala el agente de ese grupo; Windows pide permiso de administrador una vez. El equipo aparece en el grupo con su nombre de Windows.
- **Conectarte desde la web:** **Conectar** en la tarjeta o el detalle del equipo abre su escritorio dentro de Our Devices, sin instalar nada. La primera vez crea la cuenta de MeshCentral del usuario y le da permisos sobre su grupo. Si no hay sesión en Cuenta bgyato, el panel muestra un aviso para iniciarla en otra pestaña; luego **Reintentar**.
- **Permisos:** cada usuario controla solo los equipos de su grupo, sin poder editar el grupo ni compartirlo.
- **Otras formas:** en el cliente de escritorio, **Conectar** en otro de tus equipos lo abre en el navegador. También puedes entrar a `https://remote.bgyato.com`, abrir el equipo y elegir **Escritorio**, **Terminal** o **Archivos**.
- **Manual:** sin cliente (o en Linux/macOS), en MeshCentral abre tu grupo → **Agregar agente** y sigue las instrucciones.

#### Notas

- **Agentes detrás de Cloudflare:** los agentes ven el certificado de Cloudflare, no el de MeshCentral. Por eso `certUrl` apunta al propio dominio: MeshCentral descarga ese certificado y, si Cloudflare lo rota, lo vuelve a descargar. El agente sigue verificando la identidad del servidor con su propio certificado.
- **Si Cuenta bgyato no está disponible:** `MESHCENTRAL_PASSWORD_LOGIN=true` muestra el login local tras reiniciar el servicio. Solo sirve si antes creaste un usuario local desde MeshCentral (**Mi cuenta → Usuarios**).
- **Copias de seguridad:** los datos (usuarios, grupos, certificados) viven en el volumen `our-devices_meshcentral-data`. Si pierdes los certificados, hay que reinstalar los agentes.
- **Dentro del iframe:** la web abre el equipo con `hide=53` (sin la cabecera ni la barra lateral de MeshCentral, con sus pestañas) y `odconnect=1`, que hace que `remote-access/web/public/scripts/ourdevices-connect.js` pulse **Conectar** solo; con `odkiosk=1` deja solo el escritorio y con `odparent=<origen de la web>` le avisa del estado de la conexión (animación de carga, Reconectar) y atiende sus órdenes: atajos de teclado, portapapeles, escribir texto y solo ver/controlar; la lista de atajos permitidos está en el script y en `RemoteToolbar.jsx` (se carga con su huella en la URL, `?v=…`, para que el navegador no use una versión en caché). Los ids de MeshCentral van sin codificar en la URL (`@` y `$`): si llevan `%`, MeshCentral ignora `gotonode` y abre el escritorio sin equipo.
- **Antes había RustDesk:** se retiró. La columna `rustdesk_id` de `devices_entity` queda sin uso (puedes borrarla con `ALTER TABLE devices_entity DROP COLUMN rustdesk_id;`) y los clientes antiguos que aún la envían se ignoran.
- **Versión:** la imagen está fijada en `remote-access/Dockerfile`. Para actualizar, cambia la versión, reconstruye y prueba el login.

### 🔔 Alertas por dispositivo

Cada usuario las configura en **Mi cuenta → Alertas** de la web:

- **Sin reportar:** un dispositivo lleva N horas (1–168) sin enviar nada.
- **Batería baja:** el nivel está en el umbral o por debajo (5–50 %), el equipo informa que *no* está cargando y el dato tiene menos de una hora. Los equipos que no informan si cargan (PC sin batería) no generan esta alerta.

El servidor revisa cada 5 minutos (`APP_ALERTS_CHECK_INTERVAL`) y envía **un solo mensaje por usuario** con todo lo nuevo. Cada alerta sale una vez por episodio: la de conexión vuelve a armarse cuando el dispositivo reporta de nuevo, y la de batería cuando carga o sube 5 puntos por encima del umbral. Los equipos que llevan más de 7 días callados no avisan, para que al activar las alertas no llegue un correo por cada equipo olvidado. Cada dispositivo se puede silenciar desde la misma pantalla. Si ningún medio entrega el mensaje, se reintenta en la siguiente revisión.

Medios (configura al menos uno en el `.env` de la raíz; sin ninguno no se revisa nada):

- **Correo:** `SPRING_MAIL_HOST`, `SPRING_MAIL_PORT`, `SPRING_MAIL_USERNAME`, `SPRING_MAIL_PASSWORD` y `APP_ALERTS_MAIL_FROM`. Sirve el mismo SMTP de Cuenta bgyato. Para el puerto 587 usa `SPRING_MAIL_STARTTLS=true` y `SPRING_MAIL_SSL_ENABLE=false`; para 465 usa `SPRING_MAIL_STARTTLS=false` y `SPRING_MAIL_SSL_ENABLE=true`. Llega al correo de la cuenta.
- **Telegram:** crea un bot con @BotFather y define `APP_ALERTS_TELEGRAM_BOT_TOKEN` y `APP_ALERTS_TELEGRAM_BOT_USERNAME` (sin @). Cada usuario escribe `/start` al bot y pega su chat ID en la web.

**Enviar prueba** manda un mensaje por cada medio activo y muestra el resultado (máximo una vez cada 30 s). Un SMTP caído no afecta `/actuator/health`. La hora de los mensajes usa `APP_ALERTS_ZONE` (por defecto `America/Bogota`).

### Otros archivos
- **Backend:** variables de entorno (`application.yml`).
- **Cliente:** `config.json` solo con los endpoints de la API.

---

## 📡 Arquitectura
- **API REST** → punto central de datos y lógica.
- **Frontend web** → interfaz principal para usuarios.
- **Cliente de escritorio** → ejecuta actualizaciones en segundo plano y muestra datos básicos.

El agente reporta a `POST /devices/{id}/heartbeat`; el servidor registra la hora de recepción y marca el dispositivo offline si no recibe señales durante 90 segundos. Los reportes en segundo plano del móvil (`"background": true`) dejan el dispositivo en estado `background` (*Segundo plano*) durante 45 minutos y solo actualizan batería, red y ubicación. El agente también intenta reportar su desconexión al cerrar. `GET /devices/me` devuelve los equipos de la cuenta autenticada y cada respuesta incluye el último snapshot de batería, CPU, memoria, almacenamiento, red y volumen de salida. El SSID de Wi-Fi solo se conserva si el dispositivo activa expresamente esa opción; al desactivarla, el servidor borra el nombre previamente almacenado. Además del último snapshot, el servidor guarda un **historial**: una muestra de batería, CPU, memoria y almacenamiento libre cada 5 minutos (se conserva 30 días) y las **sesiones de conexión** de cada dispositivo (cuándo empezó a reportar y cuándo avisó la desconexión o dejó de enviar señales; se conservan 90 días). Ambos se consultan con `GET /devices/{id}/history?hours=24` (máximo 720) y la web los muestra en el detalle del dispositivo. Una tarea diaria (3:30) borra lo que superó la retención. El backend determina el propietario a partir de la cuenta autenticada, no de un `userId` enviado por el cliente, y todas las operaciones sobre dispositivos, especificaciones y logs verifican esa propiedad.

---

## ❗ Datos técnicos
- El cliente Python guardará de forma local en la máquina un archivo `.txt` almacenando un UUID único del equipo en las siguientes rutas:
  - **Windows:** `C:\Users\Usuario\AppData\Roaming\OurDevices\device_id.txt`
  - **macOS:** `/Users/usuario/Library/Application Support/OurDevices/device_id.txt`
  - **Linux:** `/home/usuario/.config/OurDevices/device_id.txt`
  <p> Esté archivo es importante para el registro y toma de información de especificaciones de la máquina. </p>

---

Hecho con ❤️ por Andres Yate
