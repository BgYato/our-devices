import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from "@tailwindcss/vite";
import process from 'node:process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// En desarrollo, las rutas de la API se reenvían al backend como hace nginx en producción,
// así el frontend funciona sin configurar VITE_API_URL.
const API_PATHS = '^/(auth|users|devices|device-specs|device-types|alerts|remote-access)(/|$)';

// Destino del proxy: el ambiente API_ENV (por defecto «local») de environments.json, en la
// raíz del repositorio, con los ajustes de environments.local.json. API_PROXY_TARGET lo
// reemplaza. En el build de Docker esos archivos no existen y el proxy no se usa.
function readEnvironments(name) {
  try {
    return JSON.parse(readFileSync(fileURLToPath(new URL(`../${name}`, import.meta.url)), 'utf8'));
  } catch {
    return {};
  }
}
const apiEnv = process.env.API_ENV || 'local';
const environment = {
  ...readEnvironments('environments.json')[apiEnv],
  ...readEnvironments('environments.local.json')[apiEnv],
};
const apiTarget = process.env.API_PROXY_TARGET || environment.api_url || 'http://localhost:8080';

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss()
  ],
  server: {
    proxy: {
      [API_PATHS]: { target: apiTarget, changeOrigin: true },
    },
  },
})
