# Our Devices · Frontend web

Panel web (React 19 + Vite + Tailwind CSS 4) para consultar el estado, el rendimiento y la
ubicación de los dispositivos de una cuenta.

## Desarrollo

```bash
npm install
npm run dev      # http://localhost:5173
```

El inicio de sesión usa Cuenta bgyato mediante OpenID Connect (Authorization Code + PKCE).
Registra `https://tu-dominio/oidc/callback` como redirect URI del cliente OIDC y define
`VITE_OIDC_ISSUER` y `VITE_OIDC_CLIENT_ID` en `.env`; el token se conserva en `sessionStorage`.

Las rutas de la API (`/auth`, `/users`, `/devices`, `/device-specs`, `/device-types`) se
reenvían al backend mediante el proxy de Vite: por defecto al ambiente `local` de
`environments.json` (`http://localhost:8080`). Otro ambiente: `API_ENV=docker npm run dev`;
otra dirección: `API_PROXY_TARGET=http://host:puerto npm run dev`.

`VITE_API_URL` (ver `.env.example`) solo hace falta si la API vive en otro origen; vacío
significa mismo origen.

## Scripts

| Comando           | Qué hace                         |
| ----------------- | -------------------------------- |
| `npm run dev`     | Servidor de desarrollo con HMR   |
| `npm run build`   | Build de producción en `dist/`   |
| `npm run preview` | Sirve el build localmente        |
| `npm run lint`    | ESLint                           |

## Producción

El `Dockerfile` compila la app y la sirve con nginx (`nginx.conf`), que también hace de
proxy hacia el backend y añade las cabeceras de seguridad (CSP incluida). Si se agrega un
recurso externo (por ejemplo, otro proveedor de mapas), hay que permitirlo en la CSP.

## Estructura

- `src/pages/`: pantallas (login OIDC, callback, panel, mapa general, detalle, mi cuenta, 404).
- `src/components/`: layout, navbar, tarjetas, mapas (`map/`) y UI genérica (`ui/`:
  `Modal`, `ConfirmDialog`, `LoadingButton`).
- `src/hooks/` y `src/context/`: sondeo que se pausa con la pestaña oculta, usuario actual
  compartido y toasts.
- `src/config/oidc.js`: cliente OIDC y almacenamiento de sesión.
- `src/config/axiosConfig.js`: cliente HTTP; añade el access token OIDC y redirige al login ante un 401.
